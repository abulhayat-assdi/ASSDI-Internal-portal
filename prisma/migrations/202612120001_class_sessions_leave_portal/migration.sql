-- Per-session attendance + leave portal (Gate-Access-Portal) integration.
--
-- 1) A batch can now have any number of roll calls a day (Class and Practice
--    sessions). The one-per-day key goes; existing daily roll calls stay as one
--    CLASS session each, timed at when they were first saved.
-- 2) FIELD status: out on field work (Official leave in the leave portal).
-- 3) Mapping + account-link tables for the leave portal.

ALTER TYPE "AttendanceStatus" ADD VALUE IF NOT EXISTS 'FIELD';

CREATE TYPE "AttendanceSessionKind" AS ENUM ('CLASS', 'PRACTICE');

ALTER TABLE "attendance_sessions"
  ADD COLUMN "kind" "AttendanceSessionKind" NOT NULL DEFAULT 'CLASS',
  ADD COLUMN "taken_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "attendance_sessions" SET "taken_at" = "created_at";

DROP INDEX IF EXISTS "attendance_sessions_course_id_batch_id_date_key";
CREATE INDEX "attendance_sessions_course_id_batch_id_date_idx"
  ON "attendance_sessions"("course_id", "batch_id", "date");

-- ---------- Leave portal ----------
CREATE TABLE "leave_portal_course_maps" (
  "id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "lp_course_id" INTEGER NOT NULL,
  "lp_course_name" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "leave_portal_course_maps_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "leave_portal_course_maps_course_id_key" ON "leave_portal_course_maps"("course_id");
ALTER TABLE "leave_portal_course_maps" ADD CONSTRAINT "leave_portal_course_maps_course_id_fkey"
  FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "leave_portal_batch_maps" (
  "id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "batch_id" TEXT NOT NULL,
  "lp_course_id" INTEGER NOT NULL,
  "lp_batch_id" INTEGER NOT NULL,
  "lp_batch_number" INTEGER NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "leave_portal_batch_maps_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "leave_portal_batch_maps_batch_id_key" ON "leave_portal_batch_maps"("batch_id");
CREATE INDEX "leave_portal_batch_maps_course_id_idx" ON "leave_portal_batch_maps"("course_id");
ALTER TABLE "leave_portal_batch_maps" ADD CONSTRAINT "leave_portal_batch_maps_course_id_fkey"
  FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leave_portal_batch_maps" ADD CONSTRAINT "leave_portal_batch_maps_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "leave_portal_accounts" (
  "id" TEXT NOT NULL,
  "course_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "user_id" TEXT,
  "batch_student_id" TEXT,
  "mobile" TEXT NOT NULL DEFAULT '',
  "lp_user_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ERROR',
  "last_error" TEXT NOT NULL DEFAULT '',
  "linked_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "leave_portal_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "leave_portal_accounts_course_id_user_id_key" ON "leave_portal_accounts"("course_id", "user_id");
CREATE UNIQUE INDEX "leave_portal_accounts_course_id_batch_student_id_key" ON "leave_portal_accounts"("course_id", "batch_student_id");
CREATE INDEX "leave_portal_accounts_lp_user_id_idx" ON "leave_portal_accounts"("lp_user_id");
CREATE INDEX "leave_portal_accounts_course_id_status_idx" ON "leave_portal_accounts"("course_id", "status");
ALTER TABLE "leave_portal_accounts" ADD CONSTRAINT "leave_portal_accounts_course_id_fkey"
  FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Course (tenant) isolation, same pattern as every other course-scoped table.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leave_portal_course_maps', 'leave_portal_batch_maps', 'leave_portal_accounts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY course_isolation ON %I
      USING (current_setting('app.is_super_admin', true) = 'true'
             OR course_id = current_setting('app.current_course_id', true))
      WITH CHECK (current_setting('app.is_super_admin', true) = 'true'
             OR course_id = current_setting('app.current_course_id', true))$p$, t);
  END LOOP;
END $$;
