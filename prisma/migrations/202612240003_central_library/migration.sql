-- Central book library: a book belongs to the institute, not to one course.
-- library_book_courses says which courses may borrow it, and its copies are
-- counted once across all of them. Loans, extensions and settings stay per course.

SELECT set_config('app.is_super_admin', 'true', false);

-- CreateTable
CREATE TABLE "library_book_courses" (
    "book_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "library_book_courses_pkey" PRIMARY KEY ("book_id","course_id")
);

CREATE INDEX "library_book_courses_course_id_idx" ON "library_book_courses"("course_id");

ALTER TABLE "library_book_courses" ADD CONSTRAINT "library_book_courses_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "library_books"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "library_book_courses" ADD CONSTRAINT "library_book_courses_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every book stays in the course it was added in.
INSERT INTO "library_book_courses" ("book_id", "course_id")
SELECT "id", "course_id" FROM "library_books";

-- Sales & Marketing and Telesales share one shelf: the same copies were entered
-- in both. Pair them by title + author and keep the Sales & Marketing row. No
-- other course is merged, since its copies may really be separate ones.
CREATE TEMP TABLE "_library_merge" AS
WITH "shelf" AS (
    SELECT b."id", b."is_archived", c."slug",
           lower(btrim(regexp_replace(normalize(b."title", NFC), '\s+', ' ', 'g'))) AS "title_key",
           lower(btrim(regexp_replace(normalize(COALESCE(b."author", ''), NFC), '\s+', ' ', 'g'))) AS "author_key",
           b."created_at"
    FROM "library_books" b
    JOIN "courses" c ON c."id" = b."course_id"
    WHERE c."slug" IN ('sales-marketing', 'telesales')
), "numbered" AS (
    SELECT *, row_number() OVER (
        PARTITION BY "slug", "is_archived", "title_key", "author_key" ORDER BY "created_at", "id"
    ) AS "n"
    FROM "shelf"
)
SELECT k."id" AS "keep_id", d."id" AS "drop_id"
FROM "numbered" k
JOIN "numbered" d USING ("is_archived", "title_key", "author_key", "n")
WHERE k."slug" = 'sales-marketing' AND d."slug" = 'telesales';

UPDATE "library_loans" l SET "book_id" = m."keep_id"
FROM "_library_merge" m WHERE l."book_id" = m."drop_id";

-- Same copies, so the count is not added up; never below what is already out.
UPDATE "library_books" k
SET "total_copies" = GREATEST(k."total_copies", d."total_copies", (
        SELECT count(*)::int FROM "library_loans" l
        WHERE l."book_id" = k."id" AND l."status" IN ('PENDING', 'APPROVED', 'BORROWED')
    )),
    "category" = COALESCE(k."category", d."category"),
    "description" = COALESCE(k."description", d."description"),
    "cover_url" = COALESCE(k."cover_url", d."cover_url"),
    "updated_at" = CURRENT_TIMESTAMP
FROM "_library_merge" m
JOIN "library_books" d ON d."id" = m."drop_id"
WHERE k."id" = m."keep_id";

INSERT INTO "library_book_courses" ("book_id", "course_id")
SELECT m."keep_id", d."course_id"
FROM "_library_merge" m JOIN "library_books" d ON d."id" = m."drop_id"
ON CONFLICT DO NOTHING;

DELETE FROM "library_books" b USING "_library_merge" m WHERE b."id" = m."drop_id";
DROP TABLE "_library_merge";

-- The owning course is gone (this also drops its foreign key and index).
DROP POLICY course_isolation ON "library_books";
ALTER TABLE "library_books" DROP COLUMN "course_id";
CREATE INDEX "library_books_is_archived_idx" ON "library_books"("is_archived");

ALTER TABLE "library_book_courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_book_courses" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_isolation ON "library_book_courses"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  )
  WITH CHECK (current_setting('app.is_super_admin', true) = 'true');

-- A course sees the books linked to it, plus any its students once borrowed
-- (their history must still read after a book is taken out of the course).
CREATE POLICY course_isolation ON "library_books"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR EXISTS (
      SELECT 1 FROM "library_book_courses" bc
      WHERE bc."book_id" = "library_books"."id"
        AND bc."course_id" = current_setting('app.current_course_id', true)
    )
    OR EXISTS (
      SELECT 1 FROM "library_loans" l
      WHERE l."book_id" = "library_books"."id"
        AND l."course_id" = current_setting('app.current_course_id', true)
    )
  );

SELECT set_config('app.is_super_admin', '', false);
