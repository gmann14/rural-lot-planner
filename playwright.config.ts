import { defineConfig } from "@playwright/test";

/** Runs against the built site, the same files that would be put online. Build first. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 20_000,
  reporter: "list",
  use: { baseURL: "http://localhost:4173", viewport: { width: 1280, height: 800 }, actionTimeout: 4_000, trace: process.env.CI ? "retain-on-failure" : "off" },
  // Printing to a PDF only works in Chromium, so the print tests run there alone.
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" }, testIgnore: "print.test.ts" },
    { name: "firefox", use: { browserName: "firefox" }, testIgnore: "print.test.ts" },
  ],
  webServer: { command: "npm run preview", url: "http://localhost:4173", reuseExistingServer: !process.env.CI },
});
