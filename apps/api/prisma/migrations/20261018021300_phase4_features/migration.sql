-- DropIndex
DROP INDEX "Attempt_examId_studentId_key";

-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "attemptNumber" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "furthestIndex" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "retakeGranted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "retakeReason" TEXT;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "imagePath" TEXT;

-- CreateTable
CREATE TABLE "ScoreAdjustment" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "adjustedById" TEXT NOT NULL,
    "delta" DOUBLE PRECISION NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScoreAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScoreAdjustment_attemptId_idx" ON "ScoreAdjustment"("attemptId");

-- CreateIndex
CREATE INDEX "ScoreAdjustment_adjustedById_idx" ON "ScoreAdjustment"("adjustedById");

-- CreateIndex
CREATE UNIQUE INDEX "Attempt_examId_studentId_attemptNumber_key" ON "Attempt"("examId", "studentId", "attemptNumber");

-- AddForeignKey
ALTER TABLE "ScoreAdjustment" ADD CONSTRAINT "ScoreAdjustment_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoreAdjustment" ADD CONSTRAINT "ScoreAdjustment_adjustedById_fkey" FOREIGN KEY ("adjustedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
