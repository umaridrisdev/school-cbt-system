import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import dotenv from "dotenv";

const envFile = resolve(process.cwd(), "apps/api/.env.test");
if (!existsSync(envFile)) throw new Error("Missing apps/api/.env.test; refusing migration deployment.");
dotenv.config({ path: envFile, override: true });
let database = "invalid";
let username = "";
try {
  const url = new URL(process.env.DATABASE_URL);
  database = decodeURIComponent(url.pathname.slice(1));
  username = decodeURIComponent(url.username);
} catch {}
console.log(`Database: ${database}`);
if (database !== "darussaada_cbt_test" || username !== "cbt_test") throw new Error("Refusing migrations outside the isolated test database.");

const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "db:deploy", "-w", "@cbt/api"], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
