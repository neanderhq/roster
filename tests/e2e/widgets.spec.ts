import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

let attempt = 0;
async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.31.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Roster-Test-Password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}
const noAxeViolations = async (page: Page) => {
  await settled(page);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
};
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("an employee's dashboard is made of widgets, one column on a phone", async ({ page }) => {
  await signIn(page, "eli@roster.test");
  for (const name of ["Leave balance", "Next leave", "Next holiday", "Who's away", "Your requests", "Your team"]) await expect(page.getByRole("region", { name })).toBeVisible();
  await settled(page);
  const boxes = await Promise.all(["Leave balance", "Next leave", "Next holiday"].map((name) => page.getByRole("region", { name }).boundingBox()));
  expect(new Set(boxes.map((box) => Math.round(box!.y))).size).toBe(1);
  expect(new Set(boxes.map((box) => Math.round(box!.height))).size).toBe(1);
  // One thickness for every progress bar, whatever the size of the text above it.
  const bars = await page.locator("[data-progress]").evaluateAll((all) => all.map((bar) => bar.getBoundingClientRect().height));
  expect(bars.length).toBeGreaterThan(0);
  expect(new Set(bars)).toEqual(new Set([8]));
  await noAxeViolations(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await noOverflow(page);
});

test("HR approves on the left and has their own leave at the right, and sends an invitation again", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/directory?open=invite");
  const drawer = page.getByRole("dialog", { name: "Invite person" });
  await drawer.getByLabel("Name").fill("Winnie Dahl");
  await drawer.getByLabel("Email").fill("winnie.dahl@roster.test");

  // The manager list opens with a search, by name or email. Escape closes only the list.
  const manager = drawer.getByRole("combobox", { name: "Manager" });
  await manager.click();
  const search = page.getByRole("combobox", { name: "Type to search" });
  await expect(search).toBeFocused();
  await search.fill("nobody like this");
  await expect(page.getByText("No one matches “nobody like this”")).toBeVisible();
  await expect(page.getByRole("option")).toHaveText(["None"]);
  await noAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(drawer).toBeVisible();
  await manager.click();
  await search.fill("mia@ros");
  await page.keyboard.press("Enter");
  await expect(manager).toContainText("Mia Okafor");
  await expect(manager).toBeFocused();
  await drawer.getByRole("button", { name: "Send invitation" }).click();
  await expect(drawer).toBeHidden();

  await page.goto("/");
  const invitations = page.getByRole("region", { name: /^Pending invitations/ });
  await expect(invitations).toContainText("Winnie Dahl");
  await settled(page);
  const [approve, own] = [await page.getByRole("region", { name: /^Approve leave/ }).boundingBox(), await page.getByRole("region", { name: "Your leave" }).boundingBox()];
  expect(Math.abs(approve!.y - own!.y)).toBeLessThanOrEqual(1);
  expect(own!.x).toBeGreaterThan(approve!.x + approve!.width);
  await noAxeViolations(page);
  await invitations.getByRole("button", { name: "Send again to Winnie Dahl" }).click();
  await expect(page.getByText("A new invitation was sent to Winnie Dahl")).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  await noOverflow(page);
  const tops = await Promise.all([/^Approve leave/, "Your leave", /^Pending invitations/, "Who's away", "Next holiday"].map(async (name) => (await page.getByRole("region", { name }).boundingBox())!.y));
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
});

test("the calendar has one row of controls where they fit and two where they do not", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  const middle = async (locator: ReturnType<Page["getByRole"]>) => {
    const box = (await locator.boundingBox())!;
    return Math.round(box.y + box.height / 2);
  };
  const today = page.getByRole("link", { name: "Today" });
  const search = page.getByRole("searchbox", { name: "Search people" });
  const range = page.getByRole("navigation", { name: "Days to show" });
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/calendar?range=2w&from=2026-12-28");
  await expect(page.getByRole("heading", { level: 2, name: /away/ })).toBeVisible();
  await settled(page);
  expect(Math.abs((await middle(today)) - (await middle(search)))).toBeLessThanOrEqual(1);
  expect(Math.abs((await middle(today)) - (await middle(range)))).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await settled(page);
  expect(Math.abs((await middle(today)) - (await middle(range)))).toBeLessThanOrEqual(1);
  expect(await middle(search)).toBeGreaterThan(await middle(today));
  expect(Math.abs((await middle(search)) - (await middle(page.getByRole("heading", { level: 2, name: /away/ }))))).toBeLessThanOrEqual(1);
  await noAxeViolations(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await noOverflow(page);
});
