import { config as loadDotenv } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const TEST_DATABASE = "darussaada_cbt_test";

/** Load only the test database file when one exists; never fall back to the school .env file. */
export function loadTestDatabaseConfig() {
  const candidates = [resolve(process.cwd(), "apps/api/.env.test"), resolve(process.cwd(), ".env.test")];
  const testEnv = candidates.find(existsSync);
  if (testEnv) loadDotenv({ path: testEnv, override: true });
}

/** Print only the parsed database name and refuse every target except the isolated test database. */
export function assertTestDatabase() {
  let databaseName = "invalid";
  let username = "";
  try {
    const raw = process.env.DATABASE_URL;
    if (!raw) throw new Error("missing");
    const url = new URL(raw);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("protocol");
    databaseName = decodeURIComponent(url.pathname.replace(/^\//, "")) || "invalid";
    username = decodeURIComponent(url.username);
  } catch {
    databaseName = "invalid";
  }

  console.log(`Database: ${databaseName}`);
  if (databaseName !== TEST_DATABASE || username !== "cbt_test") {
    throw new Error(`Refusing database operation; expected ${TEST_DATABASE} using the cbt_test role.`);
  }
  return databaseName;
}
