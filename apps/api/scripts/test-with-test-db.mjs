import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import dotenv from "dotenv";

const candidates = [resolve(process.cwd(), "apps/api/.env.test"), resolve(process.cwd(), ".env.test")];
const envPath = candidates.find(existsSync);
if (!envPath) throw new Error("Missing apps/api/.env.test.");
dotenv.config({ path: envPath, override: true });

let databaseName = "invalid";
let username = "";
try {
  const url = new URL(process.env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error();
  databaseName = decodeURIComponent(url.pathname.replace(/^\//, "")) || "invalid";
  username = decodeURIComponent(url.username);
} catch { databaseName = "invalid"; }
console.log(`Database: ${databaseName}`);
if (databaseName !== "darussaada_cbt_test" || username !== "cbt_test") {
  throw new Error("Refusing test run; .env.test must target darussaada_cbt_test using the cbt_test role.");
}
process.env.PORT = "3001";
process.env.NODE_ENV = "test";

const command = process.platform === "win32" ? "npm.cmd" : "npm";
const result = spawnSync(command, ["run", "test", "-w", "@cbt/api"], { stdio: "inherit", env: process.env, shell: process.platform === "win32" });
process.exit(result.status ?? 1);
