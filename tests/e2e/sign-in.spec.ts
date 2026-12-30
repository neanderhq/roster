import { expect, test } from "@playwright/test";

// Runs only against the container started with a database (see scripts/e2e-container.mjs).
test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

// Each file uses its own client address, so the sign-in rate limit (5 a minute) never crosses files.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.11" } });

const PASSWORD = "Roster-Test-Password-1";

async function signIn(page: import("@playwright/test").Page, email: string, password = PASSWORD) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("an anonymous visit to / redirects to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("a wrong password shows the generic message", async ({ page }) => {
  await signIn(page, "ana@roster.test", "definitely-not-it-1");
  await expect(page.locator("p[role=alert]")).toHaveText("Email or password is incorrect");
});

test("sign in, keep the session on reload, sign out", async ({ page }) => {
  await signIn(page, "ana@roster.test");
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Ana" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Ana" })).toBeVisible();

  // Nothing stands beside the person's row: signing out is the last entry of its menu.
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await page.getByRole("button", { name: /^User menu for/ }).click();
  await expect(page.getByRole("menuitem").last()).toHaveText("Sign out");
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("a deactivated person cannot sign in", async ({ page }) => {
  await signIn(page, "max@roster.test");
  await expect(page.locator("p[role=alert]")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the UI gallery is a 404 for a signed-in person when it is not enabled", async ({ page }) => {
  await signIn(page, "ben@roster.test");
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Ben" })).toBeVisible();
  const response = await page.goto("/dev/ui");
  expect(response?.status()).toBe(404);
});

test("responses carry the security headers and a CSP nonce", async ({ request }) => {
  const response = await request.get("/sign-in");
  const headers = response.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
});
