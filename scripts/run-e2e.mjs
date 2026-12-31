import { spawnSync } from "node:child_process";
import { readFileSync, mkdirSync } from "node:fs";
import crypto from "node:crypto";

function testDbName() {
  const content = readFileSync("apps/api/.env.test", "utf8");
  const line = content.split(/\r?\n/).find((row) => /^\s*DATABASE_URL\s*=/.test(row));
  if (!line) return "invalid";
  const raw = line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
  try {
    const u = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(u.protocol) || decodeURIComponent(u.username) !== "cbt_test") return "invalid";
    return decodeURIComponent(u.pathname.replace(/^\//, "")) || "invalid";
  } catch { return "invalid"; }
}

const db = testDbName();
console.log(`Database: ${db}`);
if (db !== "darussaada_cbt_test") throw new Error("Refusing E2E setup outside darussaada_cbt_test");

const env = { ...process.env, PILOT_PASSWORD: crypto.randomBytes(24).toString("base64url") };
mkdirSync("docs/screenshots", { recursive: true });
const runTag = crypto.randomBytes(5).toString("hex");
env.E2E_USERNAMES = [1, 2, 3, 4].map((n) => `brw${runTag}${String(n).padStart(2, "0")}`).join(",");
env.E2E_ADMIN_USERNAME = `brwa${runTag}`;
const npm = (args, options = {}) => spawnSync(
  process.platform === "win32" ? "cmd.exe" : "npm",
  process.platform === "win32" ? ["/d", "/s", "/c", `npm.cmd ${args.join(" ")}`] : args,
  { env, ...options },
);
const seed = npm(["run", "pilot:seed", "--", "--students", "4", "--questions", "4", "--minutes", "30"], { encoding: "utf8" });
if (seed.status !== 0) {
  process.stdout.write(seed.stdout || "");
  process.stderr.write(seed.stderr || "");
  if (seed.error) console.error(`Seed command failed: ${seed.error.message}`);
  process.exit(seed.status || 1);
}
process.stdout.write(seed.stdout || "");
const title = (seed.stdout || "").match(/Main Exam:\s+(PILOT EXAM run [^\r\n]+?)\s+\(EXAM,/)?.[1]?.trim();
if (!title) throw new Error("Pilot seed did not report its exam title");
env.PILOT_EXAM_TITLE = title;
const fixtures = npm(["exec", "-w", "@cbt/api", "--", "tsx", "../../scripts/e2e-browser-fixture.ts"], { encoding: "utf8" });
if (fixtures.status !== 0) {
  process.stdout.write(fixtures.stdout || "");
  process.stderr.write(fixtures.stderr || "");
  if (fixtures.error) console.error(`Fixture command failed: ${fixtures.error.message}`);
  process.exit(fixtures.status || 1);
}
process.stdout.write(fixtures.stdout || "");

const build = npm(["run", "build"], { encoding: "utf8" });
if (build.status !== 0) {
  process.stdout.write(build.stdout || "");
  process.stderr.write(build.stderr || "");
  process.exit(build.status || 1);
}
process.stdout.write(build.stdout || "");

const tests = npm(["exec", "--", "playwright", "test", "--config=playwright.config.ts"], { encoding: "utf8", stdio: "inherit" });
process.exit(tests.status || 0);
