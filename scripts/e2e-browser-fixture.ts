import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/api/src/lib/password.js";
import { assertTestDatabase, loadTestDatabaseConfig } from "../apps/api/src/lib/test-database.js";

loadTestDatabaseConfig();
assertTestDatabase();
const prisma = new PrismaClient();

async function main() {
  const password = process.env.PILOT_PASSWORD;
  const usernames = (process.env.E2E_USERNAMES || "").split(",").filter(Boolean);
  const adminUsername = process.env.E2E_ADMIN_USERNAME;
  if (!password || usernames.length !== 4 || !adminUsername) throw new Error("Missing isolated browser fixtures");
  const exam = await prisma.exam.findFirst({ where: { title: { startsWith: "PILOT EXAM run " }, status: "PUBLISHED" }, orderBy: { createdAt: "desc" }, include: { classes: true } });
  const session = await prisma.academicSession.findFirst({ where: { isCurrent: true } });
  if (!exam?.classes[0] || !session) throw new Error("Pilot exam/class/session fixture not found");
  const passwordHash = await hashPassword(password);
  await prisma.user.upsert({
    where: { username: adminUsername },
    update: { fullName: "Browser E2E Administrator", role: "ADMIN", passwordHash, active: true, mustChangePassword: false, failedLogins: 0, lockedUntil: null },
    create: { username: adminUsername, fullName: "Browser E2E Administrator", role: "ADMIN", passwordHash, mustChangePassword: false },
  });
  for (let i = 0; i < usernames.length; i++) {
    const username = usernames[i];
    const student = await prisma.user.upsert({
      where: { username },
      update: { fullName: `Browser E2E Student ${i + 1}`, role: "STUDENT", passwordHash, active: true, mustChangePassword: false, failedLogins: 0, lockedUntil: null },
      create: { username, fullName: `Browser E2E Student ${i + 1}`, role: "STUDENT", passwordHash, active: true, mustChangePassword: false },
    });
    await prisma.enrollment.upsert({
      where: { studentId_academicSessionId: { studentId: student.id, academicSessionId: session.id } },
      update: { classId: exam.classes[0].classId },
      create: { studentId: student.id, classId: exam.classes[0].classId, academicSessionId: session.id },
    });
  }
  console.log("Browser fixtures ready: four unique students on the latest pilot exam.");
}

main().catch((error) => { console.error("Browser fixture setup failed:", error instanceof Error ? error.message : "unknown error"); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
