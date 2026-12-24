-- In-portal notifications for students: homework, marks, feedback replies,
-- attendance decisions and so on. One row per student. Additive only.
CREATE TABLE "student_notifications" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "href" TEXT,
    "ref_key" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "student_notifications_user_id_created_at_idx" ON "student_notifications"("user_id", "created_at");
CREATE INDEX "student_notifications_course_id_ref_key_idx" ON "student_notifications"("course_id", "ref_key");

ALTER TABLE "student_notifications" ADD CONSTRAINT "student_notifications_course_id_fkey"
    FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_notifications" ADD CONSTRAINT "student_notifications_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Course (tenant) isolation, same pattern as other course-scoped tables.
ALTER TABLE "student_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "student_notifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_isolation ON "student_notifications"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  )
  WITH CHECK (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  );
