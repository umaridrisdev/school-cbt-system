import { isIP } from "node:net";

const pairFailures = new Map<string, { count: number; until: number }>();
const staffIpFailures = new Map<string, number[]>();
const staffUserFailures = new Map<string, number[]>();
const suspiciousEmitted = new Map<string, number>();
export const PAIR_BLOCK_MS = 5 * 60_000;
const STAFF_WINDOW_MS = 10 * 60_000;

export function normalizeIp(ip: string): string {
  const clean = ip.trim().replace(/^\[|\]$/g, "");
  const mapped = clean.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  return mapped ? mapped[1] : clean.toLowerCase();
}

function ipBits(ip: string): { bits: number; value: bigint } | null {
  const normalized = normalizeIp(ip);
  if (isIP(normalized) === 4) {
    return { bits: 32, value: normalized.split(".").reduce((n, part) => (n << 8n) | BigInt(Number(part)), 0n) };
  }
  if (isIP(normalized) !== 6) return null;
  const halves = normalized.split("::");
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  const groups = halves.length === 2 ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  if (groups.length !== 8) return null;
  return { bits: 128, value: groups.reduce((n, part) => (n << 16n) | BigInt(parseInt(part || "0", 16)), 0n) };
}

export function isIpAllowed(ip: string, configured: string | undefined): boolean {
  const candidate = ipBits(ip);
  if (!candidate) return false;
  const entries = configured?.trim()
    ? configured.split(",").map((x) => x.trim()).filter(Boolean)
    : ["127.0.0.1/32", "::1/128"];
  return entries.some((entry) => {
    const [rangeIp, prefixText] = entry.split("/");
    const range = ipBits(rangeIp);
    if (!range || range.bits !== candidate.bits) return false;
    const prefix = prefixText === undefined ? range.bits : Number(prefixText);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > range.bits) return false;
    const shift = BigInt(range.bits - prefix);
    return (range.value >> shift) === (candidate.value >> shift);
  });
}

const pairKey = (username: string, ip: string) => `${username}\u0000${normalizeIp(ip)}`;
const live = (times: number[], now: number) => times.filter((t) => now - t < STAFF_WINDOW_MS);

export function isPairBlocked(username: string, ip: string, now = Date.now()): boolean {
  const state = pairFailures.get(pairKey(username, ip));
  if (!state) return false;
  if (state.until <= now) {
    pairFailures.delete(pairKey(username, ip));
    return false;
  }
  return state.count >= 5;
}

export function recordLoginFailure(username: string, role: "STUDENT" | "TEACHER" | "ADMIN", ip: string, now = Date.now()) {
  const key = pairKey(username, ip);
  const pair = pairFailures.get(key);
  if (role === "STUDENT") {
    const count = (pair && pair.until > now ? pair.count : 0) + 1;
    pairFailures.set(key, { count, until: count >= 5 ? now + PAIR_BLOCK_MS : now + STAFF_WINDOW_MS });
  }
  if (role === "TEACHER" || role === "ADMIN") {
    const normalizedIp = normalizeIp(ip);
    const ipTimes = live(staffIpFailures.get(normalizedIp) ?? [], now);
    ipTimes.push(now);
    staffIpFailures.set(normalizedIp, ipTimes);
    const userKey = username;
    const userTimes = live(staffUserFailures.get(userKey) ?? [], now);
    userTimes.push(now);
    staffUserFailures.set(userKey, userTimes);
    const previous = suspiciousEmitted.get(userKey) ?? 0;
    if (userTimes.length >= 10 && now - previous >= STAFF_WINDOW_MS) {
      suspiciousEmitted.set(userKey, now);
      return { suspicious: true, delayMs: staffDelay(ipTimes.length) };
    }
    return { suspicious: false, delayMs: staffDelay(ipTimes.length) };
  }
  return { suspicious: false, delayMs: 0 };
}

export function staffDelayForIp(ip: string, now = Date.now()): number {
  const key = normalizeIp(ip);
  const times = live(staffIpFailures.get(key) ?? [], now);
  staffIpFailures.set(key, times);
  return staffDelay(times.length);
}

function staffDelay(failures: number) {
  return failures < 2 ? 0 : Math.min(30_000, 250 * 2 ** Math.min(failures - 2, 7));
}

export function clearLoginFailureStateForTests() {
  pairFailures.clear();
  staffIpFailures.clear();
  staffUserFailures.clear();
  suspiciousEmitted.clear();
}
