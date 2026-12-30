import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { choose, settled } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.17.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

test("HR imports holidays from a file, edits one in the small window and deletes it", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/holidays?year=2027");
  await expect(page.getByRole("heading", { level: 2, name: "Holidays" })).toBeVisible();

  await page.getByRole("button", { name: "Import" }).click();
  const dialog = page.getByRole("dialog", { name: "Import holidays" });
  const file = (content: string) => dialog.getByLabel("CSV file").setInputFiles({ name: "holidays.csv", mimeType: "text/csv", buffer: Buffer.from(content) });
  await file("date;name\n2028-12-27;File Day One\n2028-13-01;Broken\n2029-01-01;Too late\n");
  await expect(dialog.getByRole("list", { name: "2 rows need fixing" })).toContainText("Only up to 2028");
  await expect(dialog.getByRole("button", { name: /^Add/ })).toBeDisabled();

  await dialog.getByRole("button", { name: "Back" }).click();
  await file("\uFEFFdate,name\n05/12/2028,\"File Day, One\"\n06/12/2028,File Day Two\n");
  await expect(dialog.getByText("In dates like 05/12/2028, what comes first?")).toBeVisible();
  await dialog.getByRole("button", { name: "Day first" }).click();
  await expect(dialog.getByRole("list", { name: "2 new" })).toContainText("Tue 5 Dec 2028");
  await dialog.getByRole("button", { name: "Add 2 holidays" }).click();

  // The page moves to the year of the first new holiday.
  await expect(page).toHaveURL(/year=2028/);
  const list = page.getByRole("list", { name: "Holidays in 2028" });
  await expect(list).toContainText("File Day, One");

  await list.getByRole("button", { name: "Actions for File Day Two" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit holiday" });
  await expect(edit.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await edit.getByLabel("Name").fill("Renamed Day");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(list.getByRole("button", { name: "Actions for Renamed Day" })).toBeFocused();

  await list.getByRole("button", { name: "Actions for Renamed Day" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete holiday" }).click();
  await expect(list).not.toContainText("Renamed Day");
});

test("HR pastes holidays, and a later year in the address falls back to this one", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/holidays?year=2031");
  await expect(page.getByRole("combobox", { name: "Leave year" }).or(page.getByRole("combobox").first()).first()).toContainText("2027");
  await page.getByRole("button", { name: "Import" }).click();
  await page.getByLabel("Or paste a list").fill("2027-12-27 Paste Day One\n2027-12-28 Paste Day Two");
  await page.getByRole("button", { name: "Preview" }).click();
  await page.getByRole("button", { name: "Add 2 holidays" }).click();
  await expect(page.getByRole("list", { name: "Holidays in 2027" })).toContainText("Paste Day Two");
});

test("HR saves the settings and picks the time zone from the list", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/settings");
  await choose(page, "Time zone", "Africa/Nairobi");
  await choose(page, "Time zone", "Africa/Addis Ababa");
  await page.getByRole("textbox", { name: "Company name" }).fill("Roster Test Co");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
});

test("HR adds a -1 adjustment with a reason, and the table and breakdown update", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/admin/balances?year=2027&q=Dana");
  const row = page.getByRole("row", { name: /Dana Haile/ });
  const before = Number((await row.getByRole("cell").last().innerText()).trim());

  await row.getByRole("link", { name: "Dana Haile" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Dana Haile" })).toBeVisible();
  await sheet.getByLabel("Days (negative to remove)").fill("-1");
  await sheet.getByRole("button", { name: "Add adjustment" }).click();
  await expect(sheet.getByText("Reason", { exact: true })).toBeVisible();
  await expect(sheet.locator("p[role=alert]", { hasText: "Give a reason of at least 3 characters" })).toBeVisible();

  await sheet.getByLabel("Reason").fill("Correction after payroll check");
  await sheet.getByRole("button", { name: "Add adjustment" }).click();
  await expect(sheet.getByText("-1: Correction after payroll check")).toBeVisible();
  await expect(sheet.getByLabel("Balance for 2027").getByText(String(before - 1)).last()).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("row", { name: /Dana Haile/ }).getByRole("cell").last()).toHaveText(String(before - 1));
});

test("employees and managers get the not-found page for the leave admin pages", async ({ page }) => {
  await signIn(page, "mia@roster.test");
  for (const path of ["/admin/holidays", "/admin/settings", "/admin/balances"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});

test("holidays, settings and balances pass axe and fit at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  const paths = ["/admin/holidays?year=2027", "/admin/settings", "/admin/balances?year=2027"];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settled(page);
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

test("HR carries unused days into the next year for everyone, after a preview", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/balances");
  await page.getByRole("button", { name: "Carry over days" }).click();
  const drawer = page.getByRole("dialog", { name: "Carry over days" });
  await choose(drawer, "Years", "From 2027 to 2028");
  await expect(drawer.getByText("At most 5 days each.")).toBeVisible();
  await expect(drawer.getByRole("row", { name: /^Eli Cohen/ })).toContainText("5");
  await settled(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await drawer.getByRole("button", { name: /^Carry over for \d+ people$/ }).click();
  await expect(page.getByText(/^Days carried over for \d+ people$/)).toBeVisible();
  await expect(drawer).toBeHidden();
  await page.getByRole("button", { name: "Carry over days" }).click();
  await choose(drawer, "Years", "From 2027 to 2028");
  await expect(drawer.getByText("Nothing to change.")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Carry over", exact: true })).toBeDisabled();
});
