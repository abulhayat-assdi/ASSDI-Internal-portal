-- Public results link for form competitions (Battle of Cups). Null = not shared.
ALTER TABLE "competitions"
    ADD COLUMN "public_token" TEXT,
    ADD COLUMN "public_show_names" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "competitions_public_token_key" ON "competitions"("public_token");
