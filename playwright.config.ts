import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3001",
    headless: true,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" },
    screenshot: "off",
  },
  webServer: {
    command: "npm run dev:test",
    url: "http://127.0.0.1:3001/api/health",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
