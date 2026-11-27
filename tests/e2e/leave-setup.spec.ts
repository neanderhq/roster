import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  // `attempt` restarts in every worker, so the worker index keeps each sign-in's address unique.
  const address = test.info().workerIndex * 25 + attempt;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.0.117.${address}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

test("HR adds 2027 holidays by paste and they appear on the list", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/holidays?year=2027");
  await expect(page.getByRole("heading", { level: 1, name: "Holidays" })).toBeVisible();

  await page.getByRole("button", { name: "Paste list" }).click();
  await page.getByLabel("Holidays", { exact: true }).fill("2027-12-27 Paste Day One\n2027-12-28 Paste Day Two\n2027-13-01 Broken Line");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("Line 3: Enter a real date as YYYY-MM-DD")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add/ })).toBeDisabled();

  await page.getByLabel("Holidays", { exact: true }).fill("2027-12-27 Paste Day One\n2027-12-28 Paste Day Two");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("2027-12-27 (Monday) Paste Day One")).toBeVisible();
  await page.getByRole("button", { name: "Add 2 holidays" }).click();

  const list = page.getByRole("list", { name: "Holidays in 2027" });
  await expect(list.locator('input[value="Paste Day One"]')).toBeVisible();
  await expect(list.locator('input[value="Paste Day Two"]')).toBeVisible();
  await expect(list.locator('input[value="2027-12-27"]')).toBeVisible();
});

test("HR saves the settings and an invalid time zone is refused", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/settings");
  await page.getByLabel("Time zone").fill("Mars/Olympus");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.locator("p[role=alert]", { hasText: "Choose a time zone from the list" })).toBeVisible();

  await page.getByLabel("Time zone").fill("Africa/Addis_Ababa");
  await page.getByLabel("Company name").fill("Roster Test Co");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
});

test("employees and managers get the not-found page for the holiday and settings pages", async ({ page }) => {
  await signIn(page, "mia@roster.test");
  for (const path of ["/admin/holidays", "/admin/settings"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});

test("holidays and settings pass axe and fit at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  const paths = ["/admin/holidays?year=2027", "/admin/settings"];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});
