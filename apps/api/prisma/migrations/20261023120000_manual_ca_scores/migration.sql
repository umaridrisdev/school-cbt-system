CREATE TABLE "ManualAssessment" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "maxMarks" DOUBLE PRECISION NOT NULL,
    "weightMarks" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ManualAssessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ManualAssessmentScore" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ManualAssessmentScore_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ManualAssessment_classId_subjectId_termId_title_key"
  ON "ManualAssessment"("classId", "subjectId", "termId", "title");
CREATE INDEX "ManualAssessment_classId_subjectId_termId_idx"
  ON "ManualAssessment"("classId", "subjectId", "termId");
CREATE UNIQUE INDEX "ManualAssessmentScore_assessmentId_studentId_key"
  ON "ManualAssessmentScore"("assessmentId", "studentId");
CREATE INDEX "ManualAssessmentScore_studentId_idx"
  ON "ManualAssessmentScore"("studentId");

ALTER TABLE "ManualAssessment" ADD CONSTRAINT "ManualAssessment_classId_fkey"
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualAssessment" ADD CONSTRAINT "ManualAssessment_subjectId_fkey"
  FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualAssessment" ADD CONSTRAINT "ManualAssessment_termId_fkey"
  FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ManualAssessment" ADD CONSTRAINT "ManualAssessment_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualAssessmentScore" ADD CONSTRAINT "ManualAssessmentScore_assessmentId_fkey"
  FOREIGN KEY ("assessmentId") REFERENCES "ManualAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ManualAssessmentScore" ADD CONSTRAINT "ManualAssessmentScore_studentId_fkey"
  FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ManualAssessmentScore" ADD CONSTRAINT "ManualAssessmentScore_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
