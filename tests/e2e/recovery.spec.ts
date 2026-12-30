import { expect, test } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

// Each file uses its own client address, so the sign-in rate limit (5 a minute) never crosses files.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.12" } });

const OLD_PASSWORD = "Roster-Test-Password-1";
const NEW_PASSWORD = "A-completely-new-password-7";

test("reset a forgotten password, sign in, then change the password from the account page", async ({ page, request }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("dana@roster.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText("If that address belongs to an active account, a reset link is on its way. If nothing arrives, tell your HR team.");

  // The container uses the in-memory FakeSender; its mailbox is exposed for tests only.
  const mailbox = await request.get("/api/test/mailbox?to=dana@roster.test");
  expect(mailbox.status(), await mailbox.text()).toBe(200);
  const { messages } = (await mailbox.json()) as { messages: { subject: string; text: string }[] };
  const email = messages.find((message) => message.subject === "Reset your Neander Employee Directory & Leave password");
  expect(email).toBeDefined();
  const link = /(http:\/\/127\.0\.0\.1:\d+\/api\/auth\/reset-password\/[^\s\]\)"<]+)/.exec(email!.text)?.[1];
  expect(link).toBeTruthy();

  await page.goto(link!);
  await expect(page).toHaveURL(/\/reset-password\?token=/);
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Confirm password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).toHaveURL(/\/sign-in\?reset=1$/);

  await page.getByLabel("Email").fill("dana@roster.test");
  await page.getByLabel("Password", { exact: true }).fill(OLD_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("Email or password is incorrect");

  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Dana" })).toBeVisible();

  // The old address leads to the profile in Settings.
  await page.goto("/account");
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Password" }).click();
  await page.getByLabel("Current password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(OLD_PASSWORD);
  await page.getByLabel("Confirm new password", { exact: true }).fill(OLD_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed. You were signed out everywhere else.")).toBeVisible();
});

test("an unknown email gets the same message", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("nobody@roster.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText("If that address belongs to an active account, a reset link is on its way. If nothing arrives, tell your HR team.");
});
