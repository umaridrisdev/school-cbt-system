import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/password.js";
import { DEFAULT_GRADING_SCALE, gradingScaleSchema } from "@cbt/shared";
import { validateSeedAdminCredentials } from "./seed-validation.js";

const prisma = new PrismaClient();

async function main() {
  const username = process.env.SEED_ADMIN_USERNAME?.trim() ?? "";
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error("Set SEED_ADMIN_PASSWORD in .env before seeding.");
  validateSeedAdminCredentials(username, password);

  const existing = await prisma.user.findUnique({ where: { username } });
  if (!existing) {
    await prisma.user.create({
      data: {
        username,
        fullName: process.env.SEED_ADMIN_NAME ?? "System Administrator",
        role: "ADMIN",
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
      },
    });
    console.log(`Created administrator "${username}" (must change password at first login).`);
  } else {
    console.log(`Administrator "${username}" already exists; left unchanged.`);
  }

  const settings = await prisma.schoolSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, name: "Your School", passMark: 40, gradingScale: DEFAULT_GRADING_SCALE },
  });
  // Repair rows created by older logo uploads, which stored an empty array.
  if (!gradingScaleSchema.safeParse(settings.gradingScale).success)
    await prisma.schoolSettings.update({ where: { id: 1 }, data: { gradingScale: DEFAULT_GRADING_SCALE } });
}

main().finally(() => prisma.$disconnect());
