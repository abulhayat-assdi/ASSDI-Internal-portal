ALTER TABLE "batches"
    ADD COLUMN "start_date" DATE,
    ADD COLUMN "end_date" DATE,
    ADD CONSTRAINT "batches_dates_in_order" CHECK ("end_date" >= "start_date");
