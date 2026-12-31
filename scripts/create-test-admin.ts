import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/api/src/lib/password.js";
import { assertTestDatabase, loadTestDatabaseConfig } from "../apps/api/src/lib/test-database.js";

loadTestDatabaseConfig();
assertTestDatabase();
const prisma = new PrismaClient();

async function main() {
  const password = process.env.TEST_ADMIN_PASSWORD;
  if (!password || password.length < 12) throw new Error("A 12-character test password is required");
  const passwordHash = await hashPassword(password);
  await prisma.user.upsert({
    where: { username: "test.admin" },
    update: { fullName: "Test Administrator", role: "ADMIN", passwordHash, active: true, mustChangePassword: false, failedLogins: 0, lockedUntil: null },
    create: { username: "test.admin", fullName: "Test Administrator", role: "ADMIN", passwordHash, active: true, mustChangePassword: false },
  });
  console.log("Test administrator test.admin is ready in darussaada_cbt_test. Password was not displayed.");
}

main().catch((error) => { console.error("Test administrator setup failed:", error instanceof Error ? error.message : "unknown error"); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
