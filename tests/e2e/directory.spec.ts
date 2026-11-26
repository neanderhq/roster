import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.0.116.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

test("search, filters, pagination and profiles", async ({ page }) => {
  await signIn(page, "hana@roster.test");

  await page.goto("/directory");
  await page.getByLabel("Search directory").fill("Ana Silva");
  await expect(page).toHaveURL(/q=Ana\+Silva/);
  await expect(page.getByRole("row", { name: /Ana Silva/ })).toContainText("ana@roster.test");
  await expect(page.getByText("1–1 of 1")).toBeVisible();

  await page.goto("/directory?q=ROSTER.TEST");
  await expect(page.getByText("1–25 of 98")).toBeVisible();
  await expect(page.getByRole("row", { name: /Ana Silva/ })).toBeVisible();

  await page.goto("/directory?dept=&manager=&sort=department&dir=asc&page=2");
  await expect(page.getByText("26–50 of 98")).toBeVisible();
  await page.getByRole("link", { name: "Previous" }).click();
  await expect(page).toHaveURL(/sort=department&dir=asc$/);
  await expect(page.getByText("1–25 of 98")).toBeVisible();

  await page.goto("/directory?q=");
  await page.getByLabel("Department").selectOption({ label: "People" });
  await expect(page).toHaveURL(/dept=/);
  await page.getByLabel("Manager").selectOption({ label: "Mia Okafor" });
  await expect(page).toHaveURL(/manager=seed-mia/);
  await page.getByLabel("Department").selectOption({ label: "All departments" });
  await expect(page).not.toHaveURL(/dept=/);
  await expect(page.getByRole("row", { name: /Ana Silva/ })).toBeVisible();

  await page.getByRole("link", { name: "Ana Silva" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ana Silva" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mia Okafor" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Leave" })).toBeVisible();
  await expect(page.getByText("Leave details appear here")).toBeVisible();
});

test("empty search and deactivated visibility", async ({ browser, page }) => {
  await signIn(page, "hana@roster.test");

  await page.goto("/directory?q=Nobody+Matches");
  await expect(page.getByText("No one matches 'Nobody Matches'")).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();

  await page.getByLabel("Include deactivated").click();
  await expect(page).toHaveURL(/includeDeactivated=1/);
  await expect(page.getByLabel("Include deactivated")).toBeChecked();
  await page.getByLabel("Search directory").fill("Max Rivera");
  await expect(page.getByRole("row", { name: /Max Rivera/ })).toContainText("Deactivated");

  const employeeContext = await browser.newContext();
  const employee = await employeeContext.newPage();
  await signIn(employee, "ana@roster.test");
  await employee.goto("/directory?q=Max+Rivera");
  await expect(employee.getByText("No one matches 'Max Rivera'")).toBeVisible();
  await expect(employee.getByLabel("Include deactivated")).toBeHidden();
  await employeeContext.close();
});

test("leave is visible only to Ana, her manager and HR", async ({ browser }) => {
  const omarContext = await browser.newContext();
  const omar = await omarContext.newPage();
  await signIn(omar, "omar@roster.test");
  await omar.goto("/directory/seed-ana");
  await expect(omar.getByRole("heading", { level: 1, name: "Ana Silva" })).toBeVisible();
  await expect(omar.getByRole("heading", { name: "Leave" })).toBeHidden();
  await expect(omar.getByText("Leave details appear here")).toBeHidden();
  await omarContext.close();

  const managerContext = await browser.newContext();
  const manager = await managerContext.newPage();
  await signIn(manager, "chen@roster.test");
  await manager.goto("/directory/seed-ana");
  await expect(manager.getByRole("heading", { name: "Leave" })).toBeVisible();
  await expect(manager.getByText("Leave details appear here")).toBeVisible();
  await managerContext.close();

  const anaContext = await browser.newContext();
  const ana = await anaContext.newPage();
  await signIn(ana, "ana@roster.test");
  await ana.goto("/directory/seed-ana");
  await expect(ana.getByText("Leave details appear here")).toBeVisible();
  await anaContext.close();
});

test("directory passes axe and fits at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/directory?q=ROSTER.TEST");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/directory?q=ROSTER.TEST");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
