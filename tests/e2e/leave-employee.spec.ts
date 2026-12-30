import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { pickDate, settled } from "../support/fields";

// Journeys with several people sign in more than once, which is slow on a busy machine.
test.describe.configure({ timeout: 90_000 });
test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.18.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

async function pickDates(page: Page, start: string, end: string) {
  await pickDate(page, "Start date", start);
  await pickDate(page, "End date", end);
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

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Edit leave" });
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(drawer.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await pickDate(page, "End date", "2027-11-04");
  await expect(page.getByText(/Balance after this request/)).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("4 Nov");
  await expect(page.getByText("Changed once")).toBeVisible();

  await page.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Withdrawn", { exact: true }).first()).toBeVisible();

  await page.goto("/leave?tab=closed");
  await expect(page.getByRole("table").getByText("Withdrawn").first()).toBeVisible();
});

test("the dashboard and the list show seeded leave", async ({ page }) => {
  await signIn(page, "eli@roster.test");
  await expect(page.getByRole("region", { name: "Leave balance" }).getByRole("button", { name: /days? left in 2027/ })).toBeVisible();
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
    await settled(page);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
  }
});

test("a sick afternoon leaves the allowance alone, and a day off is not counted", async ({ page, browser }) => {
  await signIn(page, "eli@roster.test");
  await page.goto("/leave/new");
  await page.getByLabel("Kind of leave").click();
  await page.getByRole("option", { name: "Sick leave" }).click();
  await pickDates(page, "2027-11-08", "2027-11-08");
  await page.getByLabel("Part of the day").click();
  await page.getByRole("option", { name: "Afternoon" }).click();
  await expect(page.getByText("0.5 working days · Mon 8 Nov, afternoon")).toBeVisible();
  await expect(page.getByText("Your allowance stays as it is")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mon 8 Nov, afternoon");
  await expect(page.getByText("Sick leave", { exact: true })).toBeVisible();

  // HR takes Friday out of Eli's week.
  const hr = await (await browser.newContext()).newPage();
  await signIn(hr, "hana@roster.test");
  await hr.goto("/directory/seed-eli");
  await hr.getByRole("button", { name: "Edit", exact: true }).click();
  const drawer = hr.getByRole("dialog", { name: "Edit person" });
  await drawer.getByRole("button", { name: "Friday" }).click();
  await expect(drawer.getByRole("button", { name: "Friday" })).toHaveAttribute("aria-pressed", "false");
  await settled(hr);
  expect((await new AxeBuilder({ page: hr }).analyze()).violations).toEqual([]);
  await drawer.getByRole("button", { name: "Save changes" }).click();
  await expect(drawer).toBeHidden();
  await expect(hr.getByText("Mon–Thu")).toBeVisible();
  await hr.context().close();

  await page.goto("/leave/new");
  await pickDates(page, "2027-11-18", "2027-11-19");
  await expect(page.getByText("1 working day · Thu 18 – Fri 19 Nov")).toBeVisible();
});
