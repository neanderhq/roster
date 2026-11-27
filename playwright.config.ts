import { defineConfig } from "@playwright/test";

// The container harness (scripts/e2e-container.mjs) sets E2E_BASE_URL.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  retries: 0,
  // Every worker signs in and renders pages against one small container; more than three just queue.
  workers: 3,
  // Signing in hashes a password and renders the dashboard; a busy CI or laptop needs more than 5 s.
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: "test-results/e2e",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:8080",
    trace: "retain-on-failure",
  },
});
