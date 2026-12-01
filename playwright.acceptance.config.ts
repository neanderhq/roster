import { defineConfig } from "@playwright/test";

// The 100-person acceptance suite (gates A, B, C, E, F). The container harness
// (scripts/e2e-container.mjs --acceptance) sets E2E_BASE_URL, E2E_DATABASE_URL and
// E2E_ACTION_MANIFEST. Gates share one seeded database and change it, so they run in file
// order on one worker.
export default defineConfig({
  testDir: "tests/acceptance",
  testMatch: /gate-.*\.spec\.ts$/,
  globalSetup: "./tests/acceptance/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "test-results/acceptance/playwright.json" }]],
  outputDir: "test-results/acceptance/artifacts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:8080",
    trace: "retain-on-failure",
  },
});
