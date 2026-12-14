-- Staff notice board / program schedule (teachers + admins only).
-- users and notices have FORCE ROW LEVEL SECURITY; this is the same bypass the app uses.
SELECT set_config('app.is_super_admin', 'true', false);

-- CreateTable
CREATE TABLE "notice_categories" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#16a34a',
    "icon" TEXT NOT NULL DEFAULT '📌',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_meeting" BOOLEAN NOT NULL DEFAULT false,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notice_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_events" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "start_at" TIMESTAMP(3) NOT NULL,
    "end_at" TIMESTAMP(3),
    "all_day" BOOLEAN NOT NULL DEFAULT false,
    "location" TEXT NOT NULL DEFAULT '',
    "online_link" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "reminder_sent_at" TIMESTAMP(3),
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "series_id" TEXT,
    "legacy_notice_id" TEXT,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL DEFAULT '',
    "updated_by_id" TEXT,
    "updated_by_name" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notice_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_event_batches" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,

    CONSTRAINT "notice_event_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_event_assignees" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "notice_event_assignees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_event_recipients" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "notice_event_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_event_attachments" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "stored_path" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL DEFAULT '',
    "size" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notice_event_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_series" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "interval" INTEGER NOT NULL DEFAULT 1,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "month_day" INTEGER,
    "until_date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notice_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_event_history" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '{}',
    "actor_id" TEXT,
    "actor_name" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notice_event_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_minutes" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "discussion" TEXT NOT NULL DEFAULT '',
    "decisions" TEXT NOT NULL DEFAULT '',
    "recorded_by_id" TEXT,
    "recorded_by_name" TEXT NOT NULL DEFAULT '',
    "emailed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_minutes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_action_items" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "assignee_id" TEXT,
    "due_date" DATE,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "done_at" TIMESTAMP(3),
    "done_by_id" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_action_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_timeline_templates" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "batch_timeline_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notice_categories_course_id_archived_sort_order_idx" ON "notice_categories"("course_id", "archived", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "notice_categories_course_id_name_key" ON "notice_categories"("course_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "notice_events_legacy_notice_id_key" ON "notice_events"("legacy_notice_id");

-- CreateIndex
CREATE INDEX "notice_events_course_id_start_at_idx" ON "notice_events"("course_id", "start_at");

-- CreateIndex
CREATE INDEX "notice_events_course_id_status_idx" ON "notice_events"("course_id", "status");

-- CreateIndex
CREATE INDEX "notice_events_category_id_idx" ON "notice_events"("category_id");

-- CreateIndex
CREATE INDEX "notice_events_series_id_idx" ON "notice_events"("series_id");

-- CreateIndex
CREATE INDEX "notice_events_email_enabled_reminder_sent_at_start_at_idx" ON "notice_events"("email_enabled", "reminder_sent_at", "start_at");

-- CreateIndex
CREATE INDEX "notice_event_batches_course_id_batch_id_idx" ON "notice_event_batches"("course_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "notice_event_batches_event_id_batch_id_key" ON "notice_event_batches"("event_id", "batch_id");

-- CreateIndex
CREATE INDEX "notice_event_assignees_course_id_user_id_idx" ON "notice_event_assignees"("course_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "notice_event_assignees_event_id_user_id_key" ON "notice_event_assignees"("event_id", "user_id");

-- CreateIndex
CREATE INDEX "notice_event_recipients_course_id_user_id_idx" ON "notice_event_recipients"("course_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "notice_event_recipients_event_id_user_id_key" ON "notice_event_recipients"("event_id", "user_id");

-- CreateIndex
CREATE INDEX "notice_event_attachments_event_id_idx" ON "notice_event_attachments"("event_id");

-- CreateIndex
CREATE INDEX "notice_event_attachments_course_id_idx" ON "notice_event_attachments"("course_id");

-- CreateIndex
CREATE INDEX "notice_series_course_id_idx" ON "notice_series"("course_id");

-- CreateIndex
CREATE INDEX "notice_event_history_event_id_created_at_idx" ON "notice_event_history"("event_id", "created_at");

-- CreateIndex
CREATE INDEX "notice_event_history_course_id_idx" ON "notice_event_history"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_minutes_event_id_key" ON "meeting_minutes"("event_id");

-- CreateIndex
CREATE INDEX "meeting_minutes_course_id_idx" ON "meeting_minutes"("course_id");

-- CreateIndex
CREATE INDEX "meeting_action_items_event_id_idx" ON "meeting_action_items"("event_id");

-- CreateIndex
CREATE INDEX "meeting_action_items_course_id_assignee_id_done_idx" ON "meeting_action_items"("course_id", "assignee_id", "done");

-- CreateIndex
CREATE UNIQUE INDEX "batch_timeline_templates_course_id_name_key" ON "batch_timeline_templates"("course_id", "name");

-- AddForeignKey
ALTER TABLE "notice_categories" ADD CONSTRAINT "notice_categories_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_events" ADD CONSTRAINT "notice_events_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_events" ADD CONSTRAINT "notice_events_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "notice_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_events" ADD CONSTRAINT "notice_events_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "notice_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_batches" ADD CONSTRAINT "notice_event_batches_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_batches" ADD CONSTRAINT "notice_event_batches_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_assignees" ADD CONSTRAINT "notice_event_assignees_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_assignees" ADD CONSTRAINT "notice_event_assignees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_recipients" ADD CONSTRAINT "notice_event_recipients_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_recipients" ADD CONSTRAINT "notice_event_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_attachments" ADD CONSTRAINT "notice_event_attachments_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_series" ADD CONSTRAINT "notice_series_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_event_history" ADD CONSTRAINT "notice_event_history_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_minutes" ADD CONSTRAINT "meeting_minutes_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_action_items" ADD CONSTRAINT "meeting_action_items_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notice_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_action_items" ADD CONSTRAINT "meeting_action_items_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_timeline_templates" ADD CONSTRAINT "batch_timeline_templates_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Default categories for every existing course ─────────────────────────
-- New courses get the same set lazily (src/lib/noticeBoard/server/categories.ts).
INSERT INTO "notice_categories" ("id", "course_id", "name", "color", "icon", "sort_order", "is_meeting", "is_system", "updated_at")
SELECT gen_random_uuid()::text, c.id, d.name, d.color, d.icon, d.sort_order, d.is_meeting, true, CURRENT_TIMESTAMP
FROM "courses" c
CROSS JOIN (VALUES
  ('আবেদন',                 '#0ea5e9', '📝', 10, false),
  ('অনলাইন পরীক্ষা',          '#8b5cf6', '💻', 20, false),
  ('ভাইভা',                  '#d946ef', '🎤', 30, false),
  ('ফলাফল প্রকাশ',            '#f59e0b', '📊', 40, false),
  ('ওরিয়েন্টেশন / ক্লাস শুরু',  '#16a34a', '🎓', 50, false),
  ('মিটিং',                  '#2563eb', '🤝', 60, true),
  ('ছুটি',                   '#ef4444', '🏖️', 70, false),
  ('সাধারণ নোটিশ',            '#64748b', '📢', 80, false)
) AS d(name, color, icon, sort_order, is_meeting)
ON CONFLICT ("course_id", "name") DO NOTHING;

-- ── Copy legacy staff notices into the board ("সাধারণ নোটিশ", all-day) ─────
-- notices.date is a free-form string; a valid 'YYYY-MM-DD…' is used as the day,
-- anything else (including impossible dates like 2025-02-30) falls back to the
-- creation day. notices.description is PLAIN text, while the board renders
-- descriptions as HTML: it is HTML-escaped and its line breaks become <br>.
-- The legacy table is dropped in a later release.
CREATE FUNCTION pg_temp.nb_legacy_day(raw text, fallback timestamp) RETURNS date
LANGUAGE plpgsql AS $$
BEGIN
  IF raw ~ '^\d{4}-\d{2}-\d{2}' THEN
    RETURN substring(raw from 1 for 10)::date;
  END IF;
  RETURN (fallback AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dhaka')::date;
EXCEPTION WHEN others THEN
  RETURN (fallback AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dhaka')::date;
END $$;

CREATE FUNCTION pg_temp.nb_text_to_html(raw text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN btrim(COALESCE(raw, '')) = '' THEN ''
    ELSE '<p>' || replace(replace(replace(replace(replace(replace(replace(
           raw, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;'),
           E'\r', ''), E'\n', '<br>') || '</p>'
  END
$$;

INSERT INTO "notice_events" (
  "id", "course_id", "category_id", "title", "description", "start_at", "all_day",
  "priority", "legacy_notice_id", "created_by_id", "created_by_name", "created_at", "updated_at")
SELECT gen_random_uuid()::text, n.course_id, cat.id, n.title, pg_temp.nb_text_to_html(n.description),
  pg_temp.nb_legacy_day(n.date, n.created_at)::timestamp AT TIME ZONE 'Asia/Dhaka' AT TIME ZONE 'UTC',
  true,
  CASE WHEN n.priority IN ('urgent', 'high') THEN 'urgent'
       WHEN n.priority = 'important' THEN 'important' ELSE 'normal' END,
  n.id, n.created_by, COALESCE(n.created_by_name, ''), n.created_at, CURRENT_TIMESTAMP
FROM "notices" n
JOIN "notice_categories" cat ON cat.course_id = n.course_id AND cat.name = 'সাধারণ নোটিশ'
ON CONFLICT ("legacy_notice_id") DO NOTHING;

-- ── Edit permission for admins with an explicit permission list ──────────
-- Viewing the board is open to all staff (OPEN_DASHBOARD_PATHS); editing needs
-- notice_board_manage. Accounts on role defaults get it from the code.
UPDATE users
SET permissions = permissions || '["notice_board_manage"]'::jsonb
WHERE role = 'admin'
  AND jsonb_typeof(permissions) = 'array'
  AND jsonb_array_length(permissions) > 0
  AND NOT permissions ? 'notice_board_manage';

-- ── Course (tenant) isolation ─────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notice_categories', 'notice_events', 'notice_event_batches',
    'notice_event_assignees', 'notice_event_recipients', 'notice_event_attachments',
    'notice_series', 'notice_event_history', 'meeting_minutes', 'meeting_action_items',
    'batch_timeline_templates'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY course_isolation ON %I
      USING (current_setting('app.is_super_admin', true) = 'true'
             OR course_id = current_setting('app.current_course_id', true))
      WITH CHECK (current_setting('app.is_super_admin', true) = 'true'
             OR course_id = current_setting('app.current_course_id', true))$p$, t);
  END LOOP;
END $$;
