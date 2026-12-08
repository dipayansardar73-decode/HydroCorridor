import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  timeout: 45000,
  expect: { timeout: 10000 },
  use: {
    baseURL: process.env.HC_TEST_BASE_URL || "http://127.0.0.1:5173",
    headless: true,
    channel: "chrome",
    trace: "retain-on-failure",
  },
  workers: 1,
  reporter: [
    ["list"],
    ["json", { outputFile: "docs/browser-test-results.json" }],
  ],
});
