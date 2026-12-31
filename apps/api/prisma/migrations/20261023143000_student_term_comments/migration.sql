CREATE TABLE "StudentTermComment" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "comment" VARCHAR(1000) NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StudentTermComment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentTermComment_studentId_classId_subjectId_termId_key"
  ON "StudentTermComment"("studentId", "classId", "subjectId", "termId");
CREATE INDEX "StudentTermComment_classId_subjectId_termId_idx"
  ON "StudentTermComment"("classId", "subjectId", "termId");

ALTER TABLE "StudentTermComment" ADD CONSTRAINT "StudentTermComment_studentId_fkey"
  FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentTermComment" ADD CONSTRAINT "StudentTermComment_classId_fkey"
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentTermComment" ADD CONSTRAINT "StudentTermComment_subjectId_fkey"
  FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentTermComment" ADD CONSTRAINT "StudentTermComment_termId_fkey"
  FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentTermComment" ADD CONSTRAINT "StudentTermComment_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
