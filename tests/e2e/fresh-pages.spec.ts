import { expect, test, type Browser, type Page } from "@playwright/test";
import { pickDate } from "../support/fields";

// The browser keeps visited pages for a while. Each test visits the pages first, changes something, and then
// moves on by clicking only: every page must show the change without being loaded again.
test.describe.configure({ timeout: 90_000 });
test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

let attempt = 0;
async function signedIn(browser: Browser, email: string): Promise<Page> {
  attempt += 1;
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `203.19.${test.info().workerIndex % 250}.${attempt}` } });
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Roster-Test-Password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
  await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
  return page;
}
const go = async (page: Page, label: string, heading: string | RegExp = label) => {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: new RegExp(`^${label}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
};
const stillKept = (page: Page) => page.evaluate(() => (window as unknown as { kept?: boolean }).kept === true);

test("a request is up to date everywhere after sending, editing and withdrawing it", async ({ browser }) => {
  const page = await signedIn(browser, "eli@roster.test");
  await go(page, "My leave");
  await go(page, "Dashboard", /Hello/);
  await go(page, "My leave");

  await page.getByRole("link", { name: "Request leave" }).first().click();
  const form = page.getByRole("dialog", { name: "Request leave" });
  await pickDate(form, "Start date", "2027-12-06");
  await pickDate(form, "End date", "2027-12-07");
  await form.getByRole("button", { name: "Submit request" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  const address = page.url();

  await go(page, "My leave");
  const row = page.getByRole("row", { name: /6–7 Dec/ });
  await expect(row).toContainText("Pending");
  await row.getByRole("link", { name: /6–7 Dec/ }).first().click();
  await expect(page).toHaveURL(address);

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit leave" });
  await edit.getByLabel("Note (optional)").fill("The note after the edit");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText("The note after the edit").first()).toBeVisible();

  await page.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Request withdrawn")).toBeVisible();
  await expect(page.getByRole("button", { name: "Withdraw" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "My leave" })).toBeVisible();
  await expect(page.getByRole("row", { name: /6–7 Dec/ })).not.toContainText("Pending");
  expect(await stillKept(page)).toBe(true);
});

test("a request can be changed right after it was sent, without the page loading again", async ({ browser }) => {
  const page = await signedIn(browser, "eli@roster.test");
  await page.getByRole("link", { name: "Request leave" }).first().click();
  const form = page.getByRole("dialog", { name: "Request leave" });
  await pickDate(form, "Start date", "2027-12-15");
  await form.getByRole("button", { name: "Submit request" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit leave" });
  await edit.getByLabel("Note (optional)").fill("Changed at once");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Changed at once").first()).toBeVisible();
  await page.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Request withdrawn")).toBeVisible();
  expect(await stillKept(page)).toBe(true);
});

test("an open page can still withdraw after the note changed in another tab", async ({ browser }) => {
  const page = await signedIn(browser, "eli@roster.test");
  await page.goto("/leave/new");
  await pickDate(page, "Start date", "2027-12-13");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "Withdraw" })).toBeVisible();

  const other = await page.context().newPage();
  await other.goto(`${page.url()}/edit`);
  await other.getByLabel("Note (optional)").fill("From the other tab");
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other).toHaveURL(/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Request withdrawn")).toBeVisible();
});

test("the approvals count, the list and the calendar follow a decision", async ({ browser }) => {
  const ben = await signedIn(browser, "ben@roster.test");
  await ben.goto("/leave/new");
  await pickDate(ben, "Start date", "2027-02-04");
  await ben.getByRole("button", { name: "Submit request" }).click();
  await expect(ben).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);

  const mia = await signedIn(browser, "mia@roster.test");
  await go(mia, "Calendar", /Calendar/);
  await go(mia, "Approvals");
  const link = mia.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: /^Approvals/ });
  const before = Number((await link.getAttribute("aria-label"))?.match(/\d+/)?.[0]);
  const card = mia.getByRole("article", { name: "Leave request from Ben Carter" }).filter({ hasText: "4 Feb" });
  await card.getByRole("button", { name: "Approve Ben Carter's leave" }).click();
  await expect(mia.getByText("Approved Ben Carter's leave")).toBeVisible();
  // Other tests may settle requests of the same manager meanwhile, so it can fall by more than one.
  await expect.poll(async () => Number((await link.getAttribute("aria-label"))?.match(/\d+/)?.[0] ?? 0)).toBeLessThan(before);
  await go(mia, "Calendar", /Calendar/);
  await expect(mia.locator("main").getByRole("link", { name: /Ben Carter.*4 Feb/ }).first()).toBeVisible();
  expect(await stillKept(mia)).toBe(true);
});

test("signing in leaves no error in the browser", async ({ browser }) => {
  for (const email of ["eli@roster.test", "mia@roster.test", "hana@roster.test"]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // A library adds its styles by itself, the page refuses them, and the app has its own.
    page.on("console", (message) => (message.type() === "error" && !/status of 4\d\d|Applying inline style/.test(message.text()) ? errors.push(message.text()) : undefined));
    attempt += 1;
    await context.setExtraHTTPHeaders({ "x-forwarded-for": `203.19.${test.info().workerIndex % 250}.${attempt}` });
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("Roster-Test-Password-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
    await context.close();
  }
});
