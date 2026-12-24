-- Job details on All Batch Info: designation, business type, and two more
-- "currently doing" choices. Additive only; existing rows are unchanged.
ALTER TYPE "CurrentlyDoing" ADD VALUE IF NOT EXISTS 'Unemployed';
ALTER TYPE "CurrentlyDoing" ADD VALUE IF NOT EXISTS 'Other';

ALTER TABLE "batch_students"
    ADD COLUMN "designation" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "business_type" TEXT NOT NULL DEFAULT '';
