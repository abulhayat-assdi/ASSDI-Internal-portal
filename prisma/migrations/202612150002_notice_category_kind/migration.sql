-- Notice board: a form type per category, and English default names.
-- notice_categories has FORCE ROW LEVEL SECURITY; same bypass the app uses.
SELECT set_config('app.is_super_admin', 'true', false);

ALTER TABLE "notice_categories" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'event';

-- Form type for the seeded defaults (matched by their original Bangla names) and meetings.
UPDATE "notice_categories" SET "kind" = CASE "name"
    WHEN 'আবেদন' THEN 'application'
    WHEN 'অনলাইন পরীক্ষা' THEN 'exam'
    WHEN 'ভাইভা' THEN 'event'
    WHEN 'ফলাফল প্রকাশ' THEN 'result'
    WHEN 'ওরিয়েন্টেশন / ক্লাস শুরু' THEN 'event'
    WHEN 'মিটিং' THEN 'meeting'
    WHEN 'ছুটি' THEN 'holiday'
    WHEN 'সাধারণ নোটিশ' THEN 'notice'
    ELSE "kind" END;
UPDATE "notice_categories" SET "kind" = 'meeting' WHERE "is_meeting" = true;
UPDATE "notice_categories" SET "is_meeting" = ("kind" = 'meeting');

-- The board is English now: rename the untouched seeded defaults, unless the
-- course already has a category with the English name.
UPDATE "notice_categories" c SET "name" = m.en
FROM (VALUES
    ('আবেদন', 'Application'),
    ('অনলাইন পরীক্ষা', 'Online Exam'),
    ('ভাইভা', 'Viva'),
    ('ফলাফল প্রকাশ', 'Result'),
    ('ওরিয়েন্টেশন / ক্লাস শুরু', 'Orientation / Class Start'),
    ('মিটিং', 'Meeting'),
    ('ছুটি', 'Holiday'),
    ('সাধারণ নোটিশ', 'General Notice')
) AS m(bn, en)
WHERE c."is_system" = true AND c."name" = m.bn
  AND NOT EXISTS (SELECT 1 FROM "notice_categories" o WHERE o."course_id" = c."course_id" AND o."name" = m.en);

-- Default timeline template step titles ("{batch} — আবেদন" …) follow the rename.
UPDATE "batch_timeline_templates" SET "steps" = replace(replace(replace(replace(replace("steps"::text,
    '— আবেদন"', '— Application"'),
    '— অনলাইন পরীক্ষা"', '— Online Exam"'),
    '— ভাইভা"', '— Viva"'),
    '— ফলাফল প্রকাশ"', '— Result"'),
    '— ওরিয়েন্টেশন / ক্লাস শুরু"', '— Orientation / Class Start"')::jsonb;
UPDATE "batch_timeline_templates" SET "name" = 'Default batch timeline' WHERE "name" = 'ডিফল্ট ব্যাচ টাইমলাইন';
