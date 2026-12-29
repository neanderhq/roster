import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { choose, settled } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  // `attempt` restarts in every worker, so add the worker index to keep each sign-in's IP unique.
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.16.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

const noAxeViolations = async (page: Page, not: string[] = []) => {
  await settled(page);
  const results = await new AxeBuilder({ page }).disableRules(not).analyze();
  expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
};
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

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
  await choose(page, "Department", "People");
  await expect(page).toHaveURL(/dept=/);
  await choose(page, "Manager", "Mia Okafor");
  await expect(page).toHaveURL(/manager=seed-mia/);
  await choose(page, "Department", "All departments");
  await expect(page).not.toHaveURL(/dept=/);
  await expect(page.getByRole("row", { name: /Ben Carter/ })).toBeVisible();

  await page.getByRole("link", { name: "Ben Carter" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ben Carter" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mia Okafor" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Leave" })).toBeVisible();
  await expect(page.getByRole("term").filter({ hasText: "available" })).toBeVisible();
});

test("empty search and deactivated visibility", async ({ browser, page }) => {
  await signIn(page, "hana@roster.test");

  await page.goto("/directory?q=Nobody+Matches");
  await expect(page.getByText("No one matches 'Nobody Matches'")).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();

  await choose(page, "Status", "Deactivated");
  await expect(page).toHaveURL(/status=deactivated/);
  await page.getByLabel("Search directory").fill("Max Rivera");
  await expect(page.getByRole("row", { name: /Max Rivera/ })).toContainText("Deactivated");

  const employeeContext = await browser.newContext();
  const employee = await employeeContext.newPage();
  await signIn(employee, "ana@roster.test");
  await employee.goto("/directory?q=Max+Rivera");
  await expect(employee.getByText("No one matches 'Max Rivera'")).toBeVisible();
  await expect(employee.getByRole("combobox", { name: "Status" })).toHaveCount(0);
  await expect(employee.getByRole("combobox", { name: "Role" })).toHaveCount(0);
  await employeeContext.close();
});

test("leave is visible only to the person, their manager and HR", async ({ browser }) => {
  // Ben and Eli are not used by other specs; staff.spec.ts edits Ana and Omar and recovery.spec.ts resets Dana, all in parallel.
  const eliContext = await browser.newContext();
  const eli = await eliContext.newPage();
  await signIn(eli, "eli@roster.test");
  await eli.goto("/directory/seed-ben");
  await expect(eli.getByRole("heading", { level: 1, name: "Ben Carter" })).toBeVisible();
  await expect(eli.getByRole("heading", { name: "Leave" })).toBeHidden();
  await expect(eli.getByRole("term").filter({ hasText: "available" })).toBeHidden();
  await eliContext.close();

  const managerContext = await browser.newContext();
  const manager = await managerContext.newPage();
  await signIn(manager, "mia@roster.test");
  await manager.goto("/directory/seed-ben");
  await expect(manager.getByRole("heading", { name: "Leave" })).toBeVisible();
  await expect(manager.getByRole("term").filter({ hasText: "available" })).toBeVisible();
  await managerContext.close();

  const benContext = await browser.newContext();
  const ben = await benContext.newPage();
  await signIn(ben, "ben@roster.test");
  await ben.goto("/directory/seed-ben");
  await expect(ben.getByRole("term").filter({ hasText: "available" })).toBeVisible();
  await benContext.close();
});

test("directory passes axe and fits at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/directory?q=ROSTER.TEST");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await settled(page);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/directory?q=ROSTER.TEST");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("the org chart opens teams, finds people and works with the keyboard", async ({ page }) => {
  await signIn(page, "ana@roster.test");
  await page.goto("/directory");
  await page.getByRole("link", { name: "Org chart", exact: true }).click();
  await expect(page).toHaveURL(/view=chart/);
  const tree = page.getByRole("tree", { name: "Org chart" });
  const hana = tree.getByRole("treeitem", { name: /^Hana Tesfaye, Chief People Officer/ });
  await expect(hana).toHaveAttribute("aria-expanded", "true");
  const hugo = tree.getByRole("treeitem", { name: /^Hugo Lindgren/ });
  await expect(hugo).toHaveAttribute("aria-expanded", "false");

  // It starts with whole cards at the left edge, and says that more follow at the right.
  const box = page.locator("[data-org-box]");
  const cut = () => box.evaluate((outer) => [...outer.querySelectorAll("[data-org-card]")].filter((card) => { const [a, b] = [card.getBoundingClientRect(), outer.getBoundingClientRect()]; return a.left < b.left && a.right > b.left; }).length);
  expect(await cut()).toBe(0);
  await expect(box).toHaveAttribute("data-right", "true");
  await box.getByTitle("More to the right").click();
  await expect(box).toHaveAttribute("data-left", "true");
  const alone = page.locator("[data-org-alone]");
  if (await alone.count()) expect(await alone.evaluate((group) => group.getBoundingClientRect().left - group.closest("[data-org-box]")!.getBoundingClientRect().left)).toBeGreaterThanOrEqual(20);

  // Search opens the way to a person and marks them.
  await page.getByLabel("Search directory").fill("Ben Carter");
  await expect(page.getByText("1 person matches “Ben Carter”")).toBeVisible();
  const ben = tree.getByRole("treeitem", { name: /^Ben Carter/ });
  await expect(ben).toHaveAttribute("aria-selected", "true");
  await noOverflow(page);
  // The rule compares an item's name with all text inside it, and an open item holds its whole team.
  await noAxeViolations(page, ["label-content-name-mismatch"]);

  await ben.focus();
  await page.keyboard.press("ArrowLeft");
  const mia = tree.getByRole("treeitem", { name: /^Mia Okafor/ });
  await expect(mia).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(mia).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(tree.getByRole("treeitem", { name: /^Ana Silva/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Ana Silva" })).toBeVisible();

  await page.getByRole("link", { name: "Show in org chart" }).click();
  await expect(tree.getByRole("treeitem", { name: /^Ana Silva/ })).toHaveAttribute("aria-selected", "true");

  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
});
