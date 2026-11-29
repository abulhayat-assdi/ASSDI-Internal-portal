-- Book library: per-course catalogue of physical books, borrow requests
-- (one active per student), return-date extensions and per-course settings.
-- A copy is held while a loan is PENDING, APPROVED or BORROWED. Additive only.
-- CreateTable
CREATE TABLE "library_books" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "category" TEXT,
    "description" TEXT,
    "cover_url" TEXT,
    "total_copies" INTEGER NOT NULL,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "library_books_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_loans" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "student_uid" TEXT NOT NULL,
    "student_name" TEXT NOT NULL,
    "student_roll" TEXT NOT NULL,
    "student_batch_name" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "due_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "request_note" TEXT,
    "review_note" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),
    "decided_by_name" TEXT,
    "issued_at" TIMESTAMP(3),
    "issued_by_name" TEXT,
    "returned_at" TIMESTAMP(3),
    "returned_by_name" TEXT,
    "closed_at" TIMESTAMP(3),
    "closed_by_name" TEXT,
    "student_update_at" TIMESTAMP(3),
    "reminder_sent_for" TEXT,
    "overdue_notified_on" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "library_loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_extensions" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "loan_id" TEXT NOT NULL,
    "previous_due_date" TEXT NOT NULL,
    "requested_due_date" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "review_note" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),
    "decided_by_name" TEXT,

    CONSTRAINT "library_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_settings" (
    "course_id" TEXT NOT NULL,
    "max_loan_days" INTEGER NOT NULL DEFAULT 14,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "library_settings_pkey" PRIMARY KEY ("course_id")
);

-- CreateIndex
CREATE INDEX "library_books_course_id_is_archived_idx" ON "library_books"("course_id", "is_archived");

-- CreateIndex
CREATE INDEX "library_loans_course_id_status_idx" ON "library_loans"("course_id", "status");

-- CreateIndex
CREATE INDEX "library_loans_book_id_status_idx" ON "library_loans"("book_id", "status");

-- CreateIndex
CREATE INDEX "library_loans_student_uid_status_idx" ON "library_loans"("student_uid", "status");

-- CreateIndex
CREATE INDEX "library_extensions_course_id_status_idx" ON "library_extensions"("course_id", "status");

-- CreateIndex
CREATE INDEX "library_extensions_loan_id_idx" ON "library_extensions"("loan_id");

-- AddForeignKey
ALTER TABLE "library_books" ADD CONSTRAINT "library_books_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_loans" ADD CONSTRAINT "library_loans_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_loans" ADD CONSTRAINT "library_loans_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "library_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_extensions" ADD CONSTRAINT "library_extensions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_extensions" ADD CONSTRAINT "library_extensions_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "library_loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_settings" ADD CONSTRAINT "library_settings_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrity the app relies on (Prisma cannot express these).
ALTER TABLE "library_books" ADD CONSTRAINT "library_books_total_copies_check" CHECK ("total_copies" >= 0);
ALTER TABLE "library_settings" ADD CONSTRAINT "library_settings_max_loan_days_check" CHECK ("max_loan_days" BETWEEN 1 AND 365);
ALTER TABLE "library_loans" ADD CONSTRAINT "library_loans_status_check"
  CHECK ("status" IN ('PENDING','APPROVED','BORROWED','RETURNED','REJECTED','CANCELLED','LOST','DAMAGED'));
ALTER TABLE "library_extensions" ADD CONSTRAINT "library_extensions_status_check"
  CHECK ("status" IN ('PENDING','APPROVED','REJECTED','CANCELLED'));

-- One active loan per student, and one open extension request per loan —
-- enforced here so a double click or two tabs can never get past the app check.
CREATE UNIQUE INDEX "library_loans_one_active_per_student"
  ON "library_loans"("course_id", "student_uid")
  WHERE "status" IN ('PENDING','APPROVED','BORROWED');
CREATE UNIQUE INDEX "library_extensions_one_pending_per_loan"
  ON "library_extensions"("loan_id")
  WHERE "status" = 'PENDING';

-- Course (tenant) isolation, same pattern as other course-scoped tables.
ALTER TABLE "library_books" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_books" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_isolation ON "library_books"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  )
  WITH CHECK (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  );

ALTER TABLE "library_loans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_loans" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_isolation ON "library_loans"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  )
  WITH CHECK (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  );

ALTER TABLE "library_extensions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_extensions" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_isolation ON "library_extensions"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  )
  WITH CHECK (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  );

ALTER TABLE "library_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_isolation ON "library_settings"
  USING (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  )
  WITH CHECK (
    current_setting('app.is_super_admin', true) = 'true'
    OR course_id = current_setting('app.current_course_id', true)
  );

