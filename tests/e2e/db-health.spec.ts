import { expect, test } from "@playwright/test";

test("database readiness reports the application connection, not migration settings", async ({ request }) => {
  const response = await request.get("/api/db");
  const configured = process.env.E2E_AUTH === "1";
  expect(response.status()).toBe(configured ? 200 : 503);
  expect(await response.json()).toEqual(configured
    ? { status: "ok", database: "connected" }
    : { status: "unavailable", database: "unavailable" });
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
});
