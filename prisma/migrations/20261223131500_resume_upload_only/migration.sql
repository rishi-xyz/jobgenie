-- Resumes are uploaded, read once and forgotten; cover letters are gone.
--
-- DESTRUCTIVE, on purpose: every stored resume, resume version, resume analysis
-- and cover letter is deleted, and so is the search index's copy of each resume.
--
-- Written by hand from `prisma migrate diff`, like the migration before it: the
-- diff also wanted to drop the search columns and indexes that only exist in
-- SQL, and those statements have been left out. See prisma.config.ts.

-- The text of a resume lived on in the index. Chunks go with their document.
DELETE FROM "document" WHERE "kind" = 'RESUME';

ALTER TYPE "DocumentKind" RENAME TO "DocumentKind_old";
CREATE TYPE "DocumentKind" AS ENUM ('JOB', 'INDUSTRY_INSIGHT', 'INDUSTRY_UPDATE', 'LEARNING_ITEM');
ALTER TABLE "document"
  ALTER COLUMN "kind" TYPE "DocumentKind" USING ("kind"::text::"DocumentKind");
DROP TYPE "DocumentKind_old";

DROP TABLE "resume_analysis";
DROP TABLE "resume_version";
DROP TABLE "resume";
DROP TABLE "cover_letter";
DROP TYPE "CoverLetterStatus";
DROP TYPE "CoverLetterTone";

ALTER TABLE "interview_session"
  ADD COLUMN "fromResume" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "focus" TEXT[] DEFAULT ARRAY[]::TEXT[];
