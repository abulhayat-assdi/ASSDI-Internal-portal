-- 0054_provision_release_orphan_roll.sql
--
-- fn_provision_from_asm() (0040) failed for a student whose batch roll was
-- still held in typing_game.batch_members by an ORPHANED typing account: a
-- profile whose ASM user (public.users) had since been deleted. The insert
-- hit batch_members_batch_id_roll_number_key, the whole provisioning rolled
-- back, the student got no typing_game.profiles row, and every lesson save /
-- skip answered FORBIDDEN.
--
-- Same function as 0040, plus one step before the batch_members insert:
-- if the roll in this batch belongs to a user who no longer exists in
-- public.users, that orphan row is deactivated and its roll renamed
-- ('<roll>-orphan-<8 chars of row id>') so the real student can take it.
-- Nothing is deleted. A roll held by a REAL other ASM user (duplicate
-- accounts) is left alone and still fails loudly — that needs an admin.

CREATE OR REPLACE FUNCTION typing_game.fn_provision_from_asm()
RETURNS typing_game.profiles
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = typing_game, public, pg_temp
AS $$
DECLARE
  v_user public.users%ROWTYPE;
  v_roster_name text;
  v_roster_photo text;
  v_org_id uuid;
  v_course_id uuid;
  v_batch_id uuid;
  v_profile typing_game.profiles;
BEGIN
  -- See 0040 for why the RLS bypass is needed and safe (every lookup below
  -- is restricted to auth.uid()'s own row and derived course/batch).
  PERFORM set_config('app.is_super_admin', 'true', true);

  SELECT * INTO v_user FROM public.users WHERE id = auth.uid()::text;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'fn_provision_from_asm: no ASM user for auth.uid()';
  END IF;

  IF v_user.role <> 'student' THEN
    RAISE EXCEPTION 'fn_provision_from_asm: student-only in this phase (role=%)', v_user.role;
  END IF;

  IF v_user.course_id IS NULL OR v_user.student_batch_name IS NULL OR v_user.student_roll IS NULL THEN
    RAISE EXCEPTION 'fn_provision_from_asm: ASM user % is missing course/batch/roll', v_user.id;
  END IF;

  SELECT name, photo INTO v_roster_name, v_roster_photo
  FROM public.batch_students
  WHERE course_id = v_user.course_id
    AND batch_name = v_user.student_batch_name
    AND roll = v_user.student_roll;

  INSERT INTO typing_game.profiles (id, email, full_name, avatar_url)
  VALUES (auth.uid(), v_user.email, COALESCE(v_roster_name, v_user.display_name), v_roster_photo)
  ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, avatar_url = EXCLUDED.avatar_url
  RETURNING * INTO v_profile;

  INSERT INTO typing_game.organizations (id, name, slug, asm_course_id)
  SELECT gen_random_uuid(), c.name, c.slug, c.id FROM public.courses c WHERE c.id = v_user.course_id
  ON CONFLICT (asm_course_id) DO NOTHING;
  SELECT id INTO v_org_id FROM typing_game.organizations WHERE asm_course_id = v_user.course_id;

  INSERT INTO typing_game.courses (id, organization_id, title, slug, asm_course_id)
  VALUES (gen_random_uuid(), v_org_id, 'Typing Adventure', 'typing-adventure', v_user.course_id)
  ON CONFLICT (asm_course_id) DO NOTHING;
  SELECT id INTO v_course_id FROM typing_game.courses WHERE asm_course_id = v_user.course_id;

  INSERT INTO typing_game.batches (id, course_id, name, join_code, asm_batch_id)
  SELECT gen_random_uuid(), v_course_id, b.name, encode(gen_random_bytes(8), 'hex'), b.id
  FROM public.batches b
  WHERE b.course_id = v_user.course_id AND b.name = v_user.student_batch_name
  ON CONFLICT (asm_batch_id) DO NOTHING;
  SELECT id INTO v_batch_id FROM typing_game.batches
    WHERE course_id = v_course_id AND name = v_user.student_batch_name;

  IF v_batch_id IS NULL THEN
    RAISE EXCEPTION 'fn_provision_from_asm: no ASM batch "%" in course %', v_user.student_batch_name, v_user.course_id;
  END IF;

  INSERT INTO typing_game.user_roles (user_id, role, organization_id)
  VALUES (auth.uid(), 'student', NULL)
  ON CONFLICT (user_id, role) WHERE organization_id IS NULL DO NOTHING;

  -- NEW (0054): release this roll if an orphaned account (ASM user deleted)
  -- still holds it in this batch.
  UPDATE typing_game.batch_members m
     SET roll_number = m.roll_number || '-orphan-' || left(m.id::text, 8),
         is_active = false
   WHERE m.batch_id = v_batch_id
     AND m.roll_number = v_user.student_roll::text
     AND m.user_id <> auth.uid()
     AND NOT EXISTS (SELECT 1 FROM public.users x WHERE x.id = m.user_id::text);

  INSERT INTO typing_game.batch_members (id, batch_id, user_id, roll_number, skill_track, is_active)
  VALUES (gen_random_uuid(), v_batch_id, auth.uid(), v_user.student_roll, 'beginner', true)
  ON CONFLICT (batch_id, user_id) DO NOTHING;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION typing_game.fn_provision_from_asm() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION typing_game.fn_provision_from_asm() TO authenticated;
