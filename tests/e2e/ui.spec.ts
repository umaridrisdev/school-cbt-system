import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";

const sizes = [
  { label: "360x640", width: 360, height: 640 },
  { label: "390x844", width: 390, height: 844 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "1366x768", width: 1366, height: 768 },
];
const password = process.env.PILOT_PASSWORD;
const students = process.env.E2E_USERNAMES?.split(",") || [];
if (!password) throw new Error("E2E runner must supply an in-memory pilot password");
if (students.length !== 4) throw new Error("E2E runner must supply four disposable test users");
const admin = process.env.E2E_ADMIN_USERNAME;
if (!admin) throw new Error("E2E runner must supply a disposable administrator");

const samplePng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XmcAAAAASUVORK5CYII=", "base64");

async function login(page: Page, username: string, pass: string, portal: "student" | "staff" = "student") {
  await page.goto(portal === "staff" ? "/staff" : "/");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(pass);
  await page.getByRole("button", { name: "Sign in" }).click();
}
async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
}

test("login layout and password controls at requested viewport sizes", async ({ page }) => {
  for (const size of sizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/");
    const card = page.locator("main > div");
    await expect(card).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main header [aria-label], main header img").first()).toBeVisible();
    const center = await card.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return Math.abs((r.left + r.right) / 2 - window.innerWidth / 2) < 2 && Math.abs((r.top + r.bottom) / 2 - window.innerHeight / 2) < 12;
    });
    expect(center, `login card centered at ${size.label}`).toBeTruthy();
    await noHorizontalScroll(page);
    await page.getByLabel("Password").fill("not-a-real-password");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide" }).click();
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "password");
    await page.getByLabel("Username").fill(`wrong-${size.width}`);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Wrong username or password. Check and try again.");
    await page.screenshot({ path: `docs/screenshots/login-${size.label}.png`, fullPage: true });
  }
});

test("administrator logo upload accepts PNG/JPEG/WebP and rejects invalid files", async ({ page }) => {
  await login(page, admin!, password!, "staff");
  await expect(page.getByText("School Crest / Logo")).toBeVisible();
  const file = page.locator('input[type="file"]');

  await file.setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not-a-png-signature") });
  await expect(page.getByText(/Invalid image format/)).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/admin-logo-invalid.png", fullPage: true });
  await file.setInputFiles({ name: "vector.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg></svg>") });
  await expect(page.getByText(/Invalid image format/)).toBeVisible();
  await file.setInputFiles({ name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(512 * 1024 + 1) });
  await expect(page.getByText(/exceeds the 512 KB limit/)).toBeVisible();

  await file.setInputFiles({ name: "accepted.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]) });
  await expect(page.getByAltText("School crest")).toBeVisible();
  await file.setInputFiles({ name: "accepted.webp", mimeType: "image/webp", buffer: Buffer.from("RIFF0000WEBP") });
  await expect(page.getByAltText("School crest")).toBeVisible();
  await file.setInputFiles({ name: "school.png", mimeType: "image/png", buffer: samplePng });
  await expect(page.getByAltText("School crest")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/");
  await expect(page.getByAltText(/logo/)).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/login-with-school-logo.png", fullPage: true });
});

test("student assessment screens at all viewport sizes; calculator and paper essays", async ({ page }) => {
  test.setTimeout(120_000);
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i];
    await page.setViewportSize({ width: size.width, height: size.height });
    await login(page, students[i], password!);
    await expect(page.getByText("Student Examination Center")).toBeVisible();
    const examTitle = page.getByText(process.env.PILOT_EXAM_TITLE!, { exact: true });
    await examTitle.locator("xpath=ancestor::li").getByRole("button", { name: /Start now/ }).click();
    await page.getByRole("button", { name: "Begin examination" }).click();
    await expect(page.getByText(/^\d{2}:\d{2}$/)).toBeVisible();
    await expect(page.getByText("Paper Code:").first()).toBeVisible();
    const codeText = (await page.getByText("Paper Code:").first().innerText()).match(/[A-Z0-9]{5}/)?.[0];
    expect(codeText).toBeTruthy();
    if (i === 0) await writeFile("docs/screenshots/e2e-paper-code.txt", codeText!, "utf8");
    const question = page.locator("p.whitespace-pre-wrap").first();
    const initialFont = Number.parseFloat(await question.evaluate((el) => getComputedStyle(el).fontSize));
    await page.getByRole("button", { name: "A+", exact: true }).click();
    const largerFont = Number.parseFloat(await question.evaluate((el) => getComputedStyle(el).fontSize));
    expect(largerFont).toBeGreaterThan(initialFont);
    await page.getByRole("button", { name: "A-", exact: true }).click();
    const smallerFont = Number.parseFloat(await question.evaluate((el) => getComputedStyle(el).fontSize));
    expect(smallerFont).toBeLessThan(largerFont);
    await page.getByRole("button", { name: "Calc" }).click();
    const calculator = page.locator(".fixed.inset-0.z-50");
    for (const key of ["0", ".", "1", "+", "0", ".", "2"]) await calculator.getByRole("button", { name: key, exact: true }).click();
    await calculator.getByRole("button", { name: "=", exact: true }).click();
    await expect(page.locator(".text-emerald-400")).toHaveText("0.3");
    await page.getByRole("button", { name: "Close Calculator" }).click();
    await expect(page.getByRole("button", { name: "Calc" })).toBeVisible();
    await expect(page.getByAltText("School logo")).toBeVisible();
    await page.getByRole("button", { name: /Help/ }).click();
    await expect(page.getByRole("heading", { name: "How to Take Your Exam" })).toBeVisible();
    await page.screenshot({ path: `docs/screenshots/exam-guide-${size.label}.png`, fullPage: true });
    await page.getByRole("button", { name: /I understand/ }).click();
    await page.getByRole("button", { name: "E1", exact: true }).click();
    await expect(page.getByText(/Essay Section/)).toBeVisible();
    await expect(page.getByText(/Read-only prompt/)).toBeVisible();
    await expect(page.locator("textarea")).toHaveCount(0);
    await page.screenshot({ path: `docs/screenshots/student-exam-${size.label}.png`, fullPage: true });
    await page.getByRole("button", { name: "Submit Exam", exact: true }).click();
    await expect(page.getByText("Ready to Submit Your Exam?")).toBeVisible();
    await page.getByRole("button", { name: "Yes, submit exam" }).click();
    await expect(page.getByText(/Your exam has been submitted successfully/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Back to my exams" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
  }
});

test("teacher finds a paper by code and saves essay marks", async ({ page }) => {
  test.setTimeout(120_000);
  const markedPaperCode = await readFile("docs/screenshots/e2e-paper-code.txt", "utf8");
  expect(markedPaperCode).toMatch(/^[A-Z0-9]{5}$/);
  await login(page, "pilot.teacher", password!, "staff");
  await expect(page.getByAltText("Darussaada Academy crest").first()).toBeVisible();
  for (const size of sizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    const row = page.getByRole("row").filter({ hasText: process.env.PILOT_EXAM_TITLE! });
    await row.getByRole("button", { name: "Mark essays" }).click();
    await page.getByPlaceholder(/Paper Code/).fill(` ${markedPaperCode.toLowerCase()} `);
    const result = page.getByText(markedPaperCode, { exact: true }).first();
    await expect(result).toBeVisible({ timeout: 10_000 });
    await result.click();
    const scores = page.locator('input[type="number"]');
    await expect(scores).toHaveCount(2);
    await scores.nth(0).fill("3");
    await scores.nth(1).fill("4");
    await page.getByRole("button", { name: "Save marks" }).click();
    await expect(page.getByText(/Saved marks for/)).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: `docs/screenshots/teacher-essay-marking-${size.label}.png`, fullPage: true });
    await page.getByRole("button", { name: /Back to exam/ }).click();
  }

  const examRow = page.getByRole("row").filter({ hasText: process.env.PILOT_EXAM_TITLE! }).first();
  await examRow.getByRole("button", { name: "Results" }).click();
  await expect(page.getByText(`Results - ${process.env.PILOT_EXAM_TITLE!}`)).toBeVisible();
  const candidateRow = page.getByRole("row").filter({ hasText: students[0] });
  await candidateRow.locator('button[id^="release-"]').click();
  await expect(candidateRow.getByRole("button", { name: "Withdraw" })).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/results-released.png", fullPage: true });

  await page.locator("#tab-print-class").click();
  expect(await page.getByAltText("Darussaada Academy crest").count()).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: "docs/screenshots/result-class-sheet.png", fullPage: true });
  const classPdf = await page.pdf({ path: "docs/screenshots/result-class-sheet.pdf", printBackground: true });
  expect(classPdf.byteLength).toBeGreaterThan(1000);
  await page.locator("#tab-print-slip").click();
  expect(await page.getByAltText("Darussaada Academy crest").count()).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: "docs/screenshots/result-student-slip.png", fullPage: true });
  const slipPdf = await page.pdf({ path: "docs/screenshots/result-student-slip.pdf", printBackground: true });
  expect(slipPdf.byteLength).toBeGreaterThan(1000);

  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, students[0], password!);
  await page.getByText(process.env.PILOT_EXAM_TITLE!, { exact: true }).locator("xpath=ancestor::li").getByRole("button", { name: "View result" }).click();
  await expect(page.getByText("Objective:")).toBeVisible();
  await expect(page.getByText("Essay:")).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/student-result-released.png", fullPage: true });

  await page.getByRole("button", { name: "Back to my exams" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "pilot.teacher", password!, "staff");
  await page.getByRole("row").filter({ hasText: process.env.PILOT_EXAM_TITLE! }).first().getByRole("button", { name: "Results" }).click();
  const rowToWithdraw = page.getByRole("row").filter({ hasText: students[0] });
  await rowToWithdraw.getByRole("button", { name: "Withdraw" }).click();
  await expect(rowToWithdraw.getByRole("button", { name: "Release" })).toBeVisible();

  await page.getByRole("button", { name: "Back to exams" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, students[0], password!);
  await page.getByText(process.env.PILOT_EXAM_TITLE!, { exact: true }).locator("xpath=ancestor::li").getByRole("button", { name: "View result" }).click();
  await expect(page.getByText(/Your results will be available once marking is completed/)).toBeVisible();
  await page.getByRole("button", { name: "Back to my exams" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, "pilot.teacher", password!, "staff");
  await page.getByRole("button", { name: "Term score sheets" }).click();
  await page.getByLabel("Subject").selectOption({ label: "PILOT SUBJECT" });
  await page.getByLabel("Class").selectOption({ label: "PILOT CLASS" });
  let termValue = await page.getByLabel("Term").inputValue();
  if (!termValue) termValue = await page.getByLabel("Term").locator("option").evaluateAll((options) => {
    const option = options.find((item) => (item as HTMLOptionElement).value) as HTMLOptionElement | undefined;
    return option?.value ?? "";
  });
  expect(termValue).toBeTruthy();
  await page.getByLabel("Term").selectOption(termValue);
  const scoreSheetResponse = page.waitForResponse((response) => response.url().includes("/api/teaching/score-sheet?") && response.request().method() === "GET");
  await page.getByRole("button", { name: "Generate Score Sheet" }).click();
  const scoreSheet = await (await scoreSheetResponse).json();
  console.log(`Score sheet fixture: assessments=${scoreSheet.assessments?.length ?? 0}, valid=${scoreSheet.weightValidation?.valid}, weights=${scoreSheet.weightValidation?.totalWeight ?? "unavailable"}%`);
  const weightWarning = page.locator(".border-amber-200");
  if (!scoreSheet.weightValidation?.valid) await expect(weightWarning).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/term-score-sheet.png", fullPage: true });
  const csvDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV (Excel)" }).click();
  const download = await csvDownload;
  const csvPath = "docs/screenshots/term-score-sheet.csv";
  await download.saveAs(csvPath);
  const csvBytes = await readFile(csvPath);
  expect([...csvBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const termPdf = await page.pdf({ path: "docs/screenshots/term-score-sheet.pdf", printBackground: true });
  expect(termPdf.byteLength).toBeGreaterThan(1000);
});
