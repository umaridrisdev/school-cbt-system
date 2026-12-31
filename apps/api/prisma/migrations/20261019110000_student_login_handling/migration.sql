ALTER TABLE "SchoolSettings"
  ADD COLUMN "studentsMustChoosePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "teachersCanResetStudentPasswords" BOOLEAN NOT NULL DEFAULT false;

