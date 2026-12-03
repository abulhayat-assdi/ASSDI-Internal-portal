-- Students are asked once to write their name in English; this records when
-- that was confirmed (directly, or by an approved correction). Additive only.
ALTER TABLE "batch_students" ADD COLUMN IF NOT EXISTS "name_confirmed_at" TIMESTAMP(3);
