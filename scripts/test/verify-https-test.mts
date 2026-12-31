import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/lib/password.js";
import { assertTestDatabase } from "../../apps/api/src/lib/test-database.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
dotenv.config({ path: path.join(root, "apps/api/.env.test"), override: true });
assertTestDatabase();
const prisma = new PrismaClient();
const certDir = path.join(root, "certs/test-https");
const cert = path.join(certDir, "server.crt");
const key = path.join(certDir, "server.key");
const ca = fs.readFileSync(path.join(certDir, "ca.crt"));
if (!fs.existsSync(cert) || !fs.existsSync(key)) throw new Error("Generated HTTPS certificate files are missing.");
const port = 3443;
const username = `httpscheck${crypto.randomBytes(5).toString("hex")}`;
const password = crypto.randomBytes(24).toString("base64url");
let userId: string | undefined;
let server: ReturnType<typeof spawn> | undefined;

function requestHttps(url: string, options: https.RequestOptions = {}, body?: string) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = https.request(url, { ca, ...options }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

try {
  const user = await prisma.user.create({
    data: { username, fullName: "Temporary HTTPS Verification", role: "ADMIN", passwordHash: await hashPassword(password), mustChangePassword: false },
    select: { id: true },
  });
  userId = user.id;
  const apiDir = path.join(root, "apps/api");
  server = spawn(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "src/server.ts"], {
    cwd: apiDir,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "test",
      HTTPS_ENABLED: "true",
      COOKIE_SECURE: "true",
      SSL_CERT_PATH: cert,
      SSL_KEY_PATH: key,
      STAFF_ALLOWED_CIDRS: "127.0.0.1,::1",
    },
    stdio: "ignore",
  });

  let health: Awaited<ReturnType<typeof requestHttps>> | undefined;
  let lastNetworkError = "unknown";
  for (let i = 0; i < 20; i++) {
    try { health = await requestHttps(`https://127.0.0.1:${port}/api/health`); break; }
    catch (error) { lastNetworkError = (error as NodeJS.ErrnoException).code ?? "TLS error"; await delay(500); }
  }
  if (!health || health.status !== 200 || !health.headers["strict-transport-security"]) throw new Error(`FAIL: trusted HTTPS health request or HSTS header (${lastNetworkError}).`);
  console.log("PASS: Express /api/health succeeded over HTTPS with certs/ca.crt trusted; HSTS present.");

  const loginBody = JSON.stringify({ username, password, portal: "staff" });
  const login = await requestHttps(`https://127.0.0.1:${port}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(loginBody) } }, loginBody);
  const cookie = login.headers["set-cookie"]?.join(";") ?? "";
  if (login.status !== 200 || !/\bSecure\b/i.test(cookie)) throw new Error("FAIL: staff login did not set a Secure session cookie.");
  console.log("PASS: test administrator login set a Secure session cookie.");

  const plainHttp = await new Promise<number>((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
    req.on("error", (error: NodeJS.ErrnoException) => error.code === "ECONNRESET" ? resolve(0) : reject(error));
  });
  if (plainHttp !== 400 && plainHttp !== 0) throw new Error(`FAIL: unexpected plain HTTP response status ${plainHttp}.`);
  console.log(`PASS: plain HTTP to the HTTPS port was rejected${plainHttp ? ` with status ${plainHttp}` : " by connection reset"}.`);
} finally {
  server?.kill();
  if (userId) {
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  }
  await prisma.$disconnect();
}
