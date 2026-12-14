-- New quizzes hold results by default (teacher releases manually or on a schedule).
ALTER TABLE "quizzes" ALTER COLUMN "result_release_mode" SET DEFAULT 'HELD';
