import crypto from "node:crypto";

export const STUDENT_PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function generateStudentPassword(): string {
  return Array.from({ length: 6 }, () => STUDENT_PASSWORD_ALPHABET[crypto.randomInt(STUDENT_PASSWORD_ALPHABET.length)]).join("");
}

export function studentUsernameBase(fullName: string, admissionNumber?: string): string {
  const admission = admissionNumber?.trim();
  if (admission) return admission.toLowerCase();
  const ascii = fullName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const base = ascii.trim().split(/\s+/).slice(0, 2).join(".").replace(/[^a-z0-9.]/g, "").replace(/^\.+|\.+$/g, "");
  return (base || "student").slice(0, 58);
}

export function uniqueStudentUsername(fullName: string, taken: Set<string>, admissionNumber?: string): string | null {
  const base = studentUsernameBase(fullName, admissionNumber);
  if (!/^[a-z0-9._/-]{3,64}$/.test(base)) return null;
  const contains = (candidate: string) => [...taken].some((username) => username.toLowerCase() === candidate.toLowerCase());
  if (!contains(base)) return base;
  if (admissionNumber?.trim()) return null;
  for (let n = 2; n < 1_000_000; n++) {
    const candidate = `${base.slice(0, 64 - String(n).length)}${n}`;
    if (!contains(candidate)) return candidate;
  }
  return null;
}
