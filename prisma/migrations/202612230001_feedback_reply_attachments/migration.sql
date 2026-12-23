-- Staff reply + student attachments on course feedback. Additive only:
-- existing rows keep an empty attachment list and no reply.
ALTER TABLE "feedback"
    ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "reply_text" TEXT,
    ADD COLUMN "replied_at" TIMESTAMP(3),
    ADD COLUMN "replied_by_uid" TEXT,
    ADD COLUMN "replied_by_name" TEXT,
    ADD COLUMN "reply_seen_at" TIMESTAMP(3);

CREATE INDEX "feedback_course_id_student_uid_idx" ON "feedback"("course_id", "student_uid");
