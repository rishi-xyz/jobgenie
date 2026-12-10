-- Spoken mock interviews: a session, its ordered turns, and the four AI
-- features they spend.
--
-- Written by hand from `prisma migrate diff --from-migrations`, not by
-- `migrate dev`: job.searchVector and chunk.searchVector are STORED generated
-- columns that live only in migration SQL, so every `migrate dev` run reads
-- them as drift and offers to drop them. See prisma.config.ts.

-- CreateEnum
CREATE TYPE "InterviewStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "InterviewTurnRole" AS ENUM ('INTERVIEWER', 'CANDIDATE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AiFeature" ADD VALUE 'INTERVIEW_TURN';
ALTER TYPE "AiFeature" ADD VALUE 'INTERVIEW_REPORT';
ALTER TYPE "AiFeature" ADD VALUE 'TRANSCRIBE';
ALTER TYPE "AiFeature" ADD VALUE 'SPEAK';

-- The five DROP INDEX statements and the two DROP COLUMN statements that
-- `migrate diff` produced here have been deleted deliberately. They would
-- have dropped the FTS and trigram indexes, the pgvector HNSW index and both
-- generated searchVector columns, which the previous migration created and
-- which the Prisma datamodel cannot describe. Retrieval would have silently
-- fallen back to sequential scans over every chunk.

-- CreateTable
CREATE TABLE "interview_session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT,
    "role" TEXT NOT NULL,
    "category" "QuizCategory" NOT NULL DEFAULT 'TECHNICAL',
    "difficulty" "Difficulty" NOT NULL DEFAULT 'MEDIUM',
    "status" "InterviewStatus" NOT NULL DEFAULT 'ACTIVE',
    "plannedTurns" INTEGER NOT NULL DEFAULT 5,
    "voice" TEXT,
    "overallScore" INTEGER,
    "verdict" TEXT,
    "strengths" TEXT[],
    "improvements" TEXT[],
    "citations" JSONB,
    "model" TEXT,
    "promptVersion" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interview_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_turn" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "role" "InterviewTurnRole" NOT NULL,
    "text" TEXT NOT NULL,
    "audioMs" INTEGER,
    "score" INTEGER,
    "feedback" TEXT,
    "missed" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_turn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "interview_session_userId_startedAt_idx" ON "interview_session"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "interview_session_status_startedAt_idx" ON "interview_session"("status", "startedAt");

-- CreateIndex
CREATE INDEX "interview_session_jobId_idx" ON "interview_session"("jobId");

-- CreateIndex
CREATE INDEX "interview_turn_sessionId_position_idx" ON "interview_turn"("sessionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "interview_turn_sessionId_position_key" ON "interview_turn"("sessionId", "position");

-- AddForeignKey
ALTER TABLE "interview_session" ADD CONSTRAINT "interview_session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_session" ADD CONSTRAINT "interview_session_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_turn" ADD CONSTRAINT "interview_turn_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "interview_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

