import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Journeys with several people sign in more than once, which is slow on a busy machine.
test.describe.configure({ timeout: 90_000 });
test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  // `attempt` restarts in every worker, so the worker index keeps each sign-in's address unique.
  const address = test.info().workerIndex * 25 + attempt;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.0.118.${address}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

async function pickDates(page: Page, start: string, end: string) {
  // Typing before hydration is lost, so repeat until both fields hold the values.
  await expect(async () => {
    await page.getByLabel("Start date").fill(start);
    await page.getByLabel("End date").fill(end);
    await expect(page.getByLabel("Start date")).toHaveValue(start, { timeout: 500 });
    await expect(page.getByLabel("End date")).toHaveValue(end, { timeout: 500 });
  }).toPass();
}

// The container clock is fixed at 2027-02-01. Eli is used by no other spec that changes leave.
test("Eli submits, edits and withdraws a request", async ({ page }) => {
  await signIn(page, "eli@roster.test");
  await page.getByRole("link", { name: "My leave", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "My leave" })).toBeVisible();

  await page.goto("/leave/new");
  await expect(page.getByRole("button", { name: "Submit request" })).toBeDisabled();

  // A weekend-only range has nothing to count and cannot be submitted.
  await pickDates(page, "2027-11-06", "2027-11-07");
  await expect(page.getByText("No working days in this range")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit request" })).toBeDisabled();

  await pickDates(page, "2027-11-01", "2027-11-03");
  await expect(page.getByText(/Balance after this request: \d+ days?/)).toBeVisible();
  await page.getByLabel("Note (optional)").fill("Family visit");
  await page.getByRole("button", { name: "Submit request" }).click();

  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nov");
  await expect(page.getByText("Pending").first()).toBeVisible();
  await expect(page.getByText("Family visit")).toBeVisible();

  await page.getByRole("link", { name: /^Edit/ }).click();
  await page.getByLabel("End date").fill("2027-11-04");
  await expect(page.getByText(/Balance after this request/)).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Withdrawn", { exact: true }).first()).toBeVisible();

  await page.goto("/leave?tab=closed");
  await expect(page.getByRole("table").getByText("Withdrawn").first()).toBeVisible();
});

test("the dashboard and the list show seeded leave", async ({ page }) => {
  await signIn(page, "eli@roster.test");
  await expect(page.getByRole("heading", { name: "Available" }).or(page.getByText("Available").first())).toBeVisible();
  await page.goto("/leave?tab=approved");
  await expect(page.getByRole("table")).toContainText("Oct");
  await page.getByRole("link", { name: /Oct/ }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Oct");
  await expect(page.getByRole("button", { name: "Cancel leave" })).toBeVisible();
});

test("someone else's request is not found", async ({ page }) => {
  await signIn(page, "eli@roster.test");
  await page.goto("/leave/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("the request form and list pass axe and fit at 390 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "eli@roster.test");
  for (const path of ["/", "/leave", "/leave/new"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
  }
});
