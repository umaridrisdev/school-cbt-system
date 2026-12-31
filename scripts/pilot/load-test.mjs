#!/usr/bin/env node
/**
 * Simulates N students sitting the pilot exam at the same time, using the real HTTP API.
 * Needs only Node 18+ (already installed on the server) — no extra tools.
 *
 *   node scripts/pilot/load-test.mjs --base http://127.0.0.1:3001 --students 60
 *
 * Options
 *   --base       server URL                       (default http://localhost:3001)
 *   --password   shared pilot password            (or set PILOT_PASSWORD; avoid command-line use)
 *   --exam       specific exam id to load test    (defaults to first startable PILOT exam)
 *   --students   how many virtual students        (default 60; uses pilot001 … pilotNNN)
 *   --think      "min,max" seconds between questions (default 2,6; "0.05,0.3" for a stress run)
 *   --stagger    spread logins over this many seconds (default 10)
 *   --abandon    fraction of students who stop halfway and never submit (default 0) — tests auto-submit
 *   --expect-outage  use during a deliberate server-restart drill: failed requests are retried and reported
 *                    but do not fail the run (lost answers and failed students still do)
 *   --out        write the JSON report here       (default pilot-load-<students>-<time>.json)
 *
 * Besides speed, it checks correctness: changed answers, duplicated saves and saves that arrive out of
 * order must leave the server holding the last acknowledged answer. Run "npm run pilot:verify" afterwards
 * for the database-side audit.
 */
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import dotenv from "dotenv";

const testEnvCandidates = [resolve(process.cwd(), "apps/api/.env.test"), resolve(process.cwd(), ".env.test")];
const testEnvPath = testEnvCandidates.find(existsSync);
if (testEnvPath) dotenv.config({ path: testEnvPath, override: true });

let databaseName = "invalid";
let databaseUser = "";
try {
  const databaseUrl = new URL(process.env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol)) throw new Error();
  databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\//, "")) || "invalid";
  databaseUser = decodeURIComponent(databaseUrl.username);
} catch { databaseName = "invalid"; }
console.log(`Database: ${databaseName}`);
if (databaseName !== "darussaada_cbt_test" || databaseUser !== "cbt_test") {
  console.error("Refusing load test; DATABASE_URL must target darussaada_cbt_test using cbt_test.");
  process.exit(2);
}

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const BASE = arg("base", "http://localhost:3001").replace(/\/$/, "");
const PASSWORD = arg("password", process.env.PILOT_PASSWORD);
const STUDENTS = Number(arg("students", "60"));
const [THINK_MIN, THINK_MAX] = arg("think", "2,6").split(",").map(Number);
const STAGGER = Number(arg("stagger", "10"));
const ABANDON = Number(arg("abandon", "0"));
const EXPECT_OUTAGE = argv.includes("--expect-outage");
const EXAM_ID = arg("exam", "");
if (!PASSWORD) { console.error("Missing --password (or PILOT_PASSWORD)"); process.exit(2); }

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const rand = (a, b) => a + Math.random() * (b - a);

// ---------- metrics ----------
const lat = {};            // name -> [ms]
const fails = {};          // name -> count of non-2xx/network errors
const counters = { saveAcks: 0, saveRetries: 0, saveLost: 0, staleNotIgnored: 0, readbackMismatch: 0, fatal: 0 };
const fatals = [];
const record = (name, ms, ok) => { (lat[name] ||= []).push(ms); if (!ok) fails[name] = (fails[name] || 0) + 1; };
const pct = (arr, p) => { if (!arr?.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

class Client {
  cookie = "";
  async req(method, path, body, name) {
    const t0 = performance.now();
    let status = 0, json = null;
    try {
      const res = await fetch(BASE + path, {
        method,
        headers: { ...(body ? { "content-type": "application/json" } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      status = res.status;
      for (const c of res.headers.getSetCookie?.() ?? []) { const kv = c.split(";")[0]; if (kv.startsWith("cbt_session=")) this.cookie = kv; }
      const text = await res.text();
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    } catch (e) { json = { error: String(e) }; }
    const ms = performance.now() - t0;
    record(name, ms, status >= 200 && status < 300);
    return { status, json, ms };
  }
}

// Like the browser: keep retrying a failed save with growing delays (up to ~1 minute in total).
async function save(c, attemptId, eqId, optionId, version) {
  for (let i = 0; i < 12; i++) {
    const r = await c.req("PUT", `/api/student/attempts/${attemptId}/answers/${eqId}`, { optionId, version }, "save");
    if (r.status === 200 && r.json?.saved === true) { counters.saveAcks++; return r.json; }
    if (r.status >= 400 && r.status < 500) { counters.saveLost++; fatals.push(`save rejected ${r.status}: ${JSON.stringify(r.json)}`); return null; }
    counters.saveRetries++;
    await sleep(Math.min(8, 0.5 * 2 ** i));
  }
  counters.saveLost++;
  return null;
}

async function student(vu) {
  const username = `pilot${String(vu).padStart(3, "0")}`;
  const c = new Client();
  try {
    await sleep(rand(0, STAGGER));
    const login = await c.req("POST", "/api/auth/login", { username, password: PASSWORD, portal: "student" }, "login");
    if (login.status !== 200) throw new Error(`${username}: login failed (${login.status}) ${JSON.stringify(login.json)}`);

    const list = await c.req("GET", "/api/student/exams", null, "exams");
    const exam = list.json?.exams?.find((e) => e.canStart && (EXAM_ID ? e.id === EXAM_ID : e.title.startsWith("PILOT")));
    if (!exam) throw new Error(`${username}: no startable PILOT exam (run npm run pilot:seed)`);

    const start = await c.req("POST", `/api/student/exams/${exam.id}/start`, null, "start");
    if (![200, 201].includes(start.status)) throw new Error(`${username}: start failed (${start.status}) ${JSON.stringify(start.json)}`);
    const attemptId = start.json.attemptId;

    const att = await c.req("GET", `/api/student/attempts/${attemptId}`, null, "load");
    const questions = att.json?.questions;
    if (!questions?.length) throw new Error(`${username}: attempt had no questions`);
    if (JSON.stringify(att.json).includes("isCorrect")) throw new Error(`${username}: SECURITY - correct answers were sent to the student`);

    const stopAt = Math.random() < ABANDON ? Math.floor(questions.length / 2) : questions.length;
    const finals = {};
    for (let qi = 0; qi < stopAt; qi++) {
      if (qi > 0 && att.json?.exam?.allowBacktrack === false) {
        const progress = await c.req("POST", `/api/student/attempts/${attemptId}/progress`, { index: qi }, "progress");
        if (progress.status !== 200) throw new Error(`${username}: progress failed at question ${qi + 1} (${progress.status})`);
      }
      const q = questions[qi];
      if (!q.options || q.options.length === 0) continue; // Essay question: student writes on physical paper
      await sleep(rand(THINK_MIN, THINK_MAX));
      const count = q.options.length;
      // The final answer is option index (student number + question number) mod count of the order shown.
      // "npm run pilot:verify" recomputes the same index from the database.
      const finalId = q.options[(vu + qi) % count].id;
      const otherId = q.options[(vu + qi + 1) % count].id;
      const roll = Math.random();
      if (roll < 0.10) {                              // changed their mind: v1 then v2
        await save(c, attemptId, q.id, otherId, 1);
        await sleep(rand(0.05, 0.3));
        await save(c, attemptId, q.id, finalId, 2);
      } else if (roll < 0.20) {                       // v2 arrives BEFORE v1: the stale one must be ignored
        await save(c, attemptId, q.id, finalId, 2);
        const stale = await save(c, attemptId, q.id, otherId, 1);
        if (stale && stale.optionId !== finalId) counters.staleNotIgnored++;
      } else if (roll < 0.25) {                       // duplicate request (retry after a lost response)
        await save(c, attemptId, q.id, finalId, 1);
        await save(c, attemptId, q.id, finalId, 1);
      } else {
        await save(c, attemptId, q.id, finalId, 1);
      }
      finals[q.id] = finalId;
    }
    if (stopAt < questions.length) return;            // abandoned: server must auto-submit at the deadline

    // Read back what the server holds, as a refreshed browser would.
    const back = await c.req("GET", `/api/student/attempts/${attemptId}`, null, "load");
    for (const [qid, id] of Object.entries(finals)) if (back.json?.answers?.[qid]?.optionId !== id) counters.readbackMismatch++;

    const sub = await c.req("POST", `/api/student/attempts/${attemptId}/submit`, null, "submit");
    if (sub.status !== 200) throw new Error(`${username}: submit failed (${sub.status}) ${JSON.stringify(sub.json)}`);
    const done = await c.req("GET", `/api/student/attempts/${attemptId}`, null, "load");
    if (done.json?.attempt?.status !== "SUBMITTED") throw new Error(`${username}: attempt not SUBMITTED after submit`);
  } catch (e) {
    counters.fatal++;
    fatals.push(String(e.message || e));
  }
}

// ---------- run ----------
console.log(`Load test: ${STUDENTS} students -> ${BASE}  (think ${THINK_MIN}-${THINK_MAX}s, stagger ${STAGGER}s${ABANDON ? `, abandon ${ABANDON * 100}%` : ""})`);
const health = await fetch(`${BASE}/api/health`).then((r) => r.json()).catch(() => null);
if (!health?.ok) { console.error("Server is not answering /api/health - is it running and is the address right?"); process.exit(2); }

const started = Date.now();
const ticker = setInterval(() => process.stdout.write(`\r  ${((Date.now() - started) / 1000).toFixed(0)}s  saves acknowledged: ${counters.saveAcks}  retries: ${counters.saveRetries}   `), 1000);
await Promise.all(Array.from({ length: STUDENTS }, (_, i) => student(i + 1)));
clearInterval(ticker);
const seconds = (Date.now() - started) / 1000;

// ---------- report ----------
const totalReq = Object.values(lat).reduce((s, a) => s + a.length, 0);
const totalFail = Object.values(fails).reduce((s, n) => s + n, 0);
const errorRate = totalReq ? totalFail / totalReq : 0;
const stats = {};
for (const [name, arr] of Object.entries(lat)) stats[name] = { count: arr.length, failed: fails[name] || 0, p50: pct(arr, 50), p95: pct(arr, 95), p99: pct(arr, 99), max: Math.max(...arr) };

const limits = [
  ["login p95 < 2000 ms", (stats.login?.p95 ?? 0) < 2000],
  ["start p95 < 1500 ms", (stats.start?.p95 ?? 0) < 1500],
  ["answer save p95 < 500 ms", (stats.save?.p95 ?? 0) < 500],
  ["answer save p99 < 1000 ms", (stats.save?.p99 ?? 0) < 1000],
  ["submit p95 < 2000 ms", (stats.submit?.p95 ?? 0) < 2000],
  [EXPECT_OUTAGE ? `request errors tolerated during outage drill (${(errorRate * 100).toFixed(1)}%)` : "request error rate < 1%", EXPECT_OUTAGE || errorRate < 0.01],
  ["no student failed to finish", counters.fatal === 0],
  ["no answer lost (all saves eventually acknowledged)", counters.saveLost === 0],
  ["stale/out-of-order saves ignored", counters.staleNotIgnored === 0],
  ["server read-back matches last acknowledged answer", counters.readbackMismatch === 0],
];

console.log(`\n\nFinished in ${seconds.toFixed(1)} s - ${totalReq} requests (${(totalReq / seconds).toFixed(1)}/s), ${counters.saveAcks} saves acknowledged`);
console.log("\nstep      count   failed    p50     p95     p99     max   (ms)");
for (const [name, s] of Object.entries(stats))
  console.log(`${name.padEnd(8)} ${String(s.count).padStart(6)} ${String(s.failed).padStart(8)} ${s.p50.toFixed(0).padStart(6)} ${s.p95.toFixed(0).padStart(7)} ${s.p99.toFixed(0).padStart(7)} ${s.max.toFixed(0).padStart(7)}`);
console.log(`\nsave retries: ${counters.saveRetries}   saves lost: ${counters.saveLost}   students that failed: ${counters.fatal}`);
if (fatals.length) console.log("Problems:\n  " + [...new Set(fatals)].slice(0, 8).join("\n  "));
console.log("");
for (const [label, ok] of limits) console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
const pass = limits.every(([, ok]) => ok);
console.log(pass ? "\nLOAD TEST PASSED - now run: npm run pilot:verify" : "\nLOAD TEST FAILED");

const out = arg("out", `pilot-load-${STUDENTS}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), base: BASE, students: STUDENTS, think: [THINK_MIN, THINK_MAX], seconds, totalReq, errorRate, stats, counters, fatals: [...new Set(fatals)], results: Object.fromEntries(limits), pass }, null, 2));
console.log(`Report written to ${out}`);
process.exit(pass ? 0 : 1);
