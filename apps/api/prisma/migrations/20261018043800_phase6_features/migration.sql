-- CreateEnum
CREATE TYPE "ExamKind" AS ENUM ('CA', 'EXAM');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('MCQ', 'ESSAY');

-- CreateEnum
CREATE TYPE "CalculatorType" AS ENUM ('NONE', 'BASIC', 'SCIENTIFIC');

-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "essayScore" DOUBLE PRECISION,
ADD COLUMN     "objectiveScore" DOUBLE PRECISION,
ADD COLUMN     "paperCode" TEXT;

-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "calculator" "CalculatorType" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "kind" "ExamKind" NOT NULL DEFAULT 'EXAM',
ADD COLUMN     "weightMarks" INTEGER NOT NULL DEFAULT 60;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "type" "QuestionType" NOT NULL DEFAULT 'MCQ';

-- AlterTable
ALTER TABLE "SchoolSettings" ADD COLUMN     "defaultCaWeight" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "defaultExamWeight" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "logoData" BYTEA,
ADD COLUMN     "logoMime" TEXT,
ADD COLUMN     "logoVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "EssayScore" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "examQuestionId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "markedById" TEXT NOT NULL,
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "comment" TEXT,

    CONSTRAINT "EssayScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EssayScore_attemptId_idx" ON "EssayScore"("attemptId");

-- CreateIndex
CREATE INDEX "EssayScore_markedById_idx" ON "EssayScore"("markedById");

-- CreateIndex
CREATE UNIQUE INDEX "EssayScore_attemptId_examQuestionId_key" ON "EssayScore"("attemptId", "examQuestionId");

-- CreateIndex
CREATE UNIQUE INDEX "Attempt_examId_paperCode_key" ON "Attempt"("examId", "paperCode");

-- AddForeignKey
ALTER TABLE "EssayScore" ADD CONSTRAINT "EssayScore_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EssayScore" ADD CONSTRAINT "EssayScore_examQuestionId_fkey" FOREIGN KEY ("examQuestionId") REFERENCES "ExamQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EssayScore" ADD CONSTRAINT "EssayScore_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
