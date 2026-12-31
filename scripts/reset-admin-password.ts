import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/api/src/lib/password.js";

const prisma = new PrismaClient();

async function main() {
  const args = process.argv.slice(2);
  const password = args[0]?.trim();

  if (!password || password.length < 8) {
    console.error("Error: You must provide a new password argument with at least 8 characters.");
    console.error("Usage: npm run admin:reset -- <new-password>");
    process.exit(1);
  }

  const username = process.env.SEED_ADMIN_USERNAME ?? "admin";
  const passwordHash = await hashPassword(password);

  const user = await prisma.user.upsert({
    where: { username },
    update: {
      passwordHash,
      failedLogins: 0,
      lockedUntil: null,
      active: true,
      mustChangePassword: false,
    },
    create: {
      username,
      fullName: process.env.SEED_ADMIN_NAME ?? "System Administrator",
      role: "ADMIN",
      passwordHash,
      active: true,
      mustChangePassword: false,
    },
  });

  console.log(`SUCCESS: Admin credentials reset for user "${user.username}". Account is unlocked.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
