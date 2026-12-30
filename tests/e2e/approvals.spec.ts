import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { pickDate, settled } from "../support/fields";

// Journeys with several people sign in more than once, which is slow on a busy machine.
test.describe.configure({ timeout: 90_000 });
test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.19.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

async function newPage(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  return page;
}

/** Ben submits a request through the form. Ben's manager is Mia. */
async function submitAs(browser: Browser, start: string, end: string): Promise<void> {
  const ben = await newPage(browser, "ben@roster.test");
  await ben.goto("/leave/new");
  await pickDate(ben, "Start date", start);
  await pickDate(ben, "End date", end);
  await expect(ben.getByText(/Balance after this request/)).toBeVisible();
  await ben.getByRole("button", { name: "Submit request" }).click();
  await expect(ben).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await ben.context().close();
}

test("a manager can decide on the page the email links to", async ({ browser }) => {
  const ben = await newPage(browser, "ben@roster.test");
  await ben.goto("/leave/new");
  await pickDate(ben, "Start date", "2027-10-25");
  await pickDate(ben, "End date", "2027-10-25");
  await ben.getByRole("button", { name: "Submit request" }).click();
  await expect(ben).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await expect(ben.getByRole("button", { name: /Approve/ })).toHaveCount(0);

  const mia = await newPage(browser, "mia@roster.test");
  await mia.goto(ben.url());
  await mia.getByRole("button", { name: "Approve Ben Carter's leave" }).click();
  await expect(mia.getByText("Approved Ben Carter's leave")).toBeVisible();
  await expect(mia.getByRole("button", { name: /Approve/ })).toHaveCount(0);
});

test("the dashboard shows the waiting request, opens it in a drawer and decides it", async ({ browser }) => {
  const ben = await newPage(browser, "ben@roster.test");
  await ben.goto("/leave/new");
  await pickDate(ben, "Start date", "2027-10-28");
  await ben.getByRole("button", { name: "Submit request" }).click();
  await expect(ben).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  const id = ben.url().split("/").pop()!;
  // Someone without anyone to approve for is not shown an empty list of approvals.
  await ben.goto("/");
  await expect(ben.getByRole("heading", { name: "Leave balance" })).toBeVisible();
  await expect(ben.getByRole("heading", { name: "Approve leave" })).toHaveCount(0);
  await expect(ben.getByRole("region", { name: "Your requests" })).toContainText("Waiting for Mia Okafor since");

  const mia = await newPage(browser, "mia@roster.test");
  await mia.goto(`/?request=${id}`);
  const drawer = mia.getByRole("dialog", { name: "Ben Carter's leave request" });
  await expect(drawer).toContainText("Pending");
  await drawer.getByRole("button", { name: "Approve Ben Carter's leave" }).click();
  await expect(drawer).toContainText("Approved");
  await expect(drawer.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await mia.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(mia).toHaveURL(/\/$/);
  await expect(mia.locator(`main a[href="/?request=${id}"]`)).toHaveCount(0);
});

test("a lost connection is reported and the request can be sent again", async ({ browser }) => {
  const ben = await newPage(browser, "ben@roster.test");
  await ben.goto("/leave/new");
  await pickDate(ben, "Start date", "2027-10-26");
  const submit = ben.getByRole("button", { name: "Submit request" });
  await expect(submit).toBeEnabled();
  await ben.context().setOffline(true);
  await submit.click();
  await expect(ben.getByRole("alert").filter({ hasText: "Check your connection" })).toBeVisible();
  await ben.context().setOffline(false);
  await submit.click();
  await expect(ben).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
});

// Ben's requests are decided by Mia only here; leave-employee.spec.ts uses Eli.
test("a manager approves and rejects, and the employee sees the outcome", async ({ browser }) => {
  await submitAs(browser, "2027-11-15", "2027-11-16");
  await submitAs(browser, "2027-11-22", "2027-11-23");

  const mia = await newPage(browser, "mia@roster.test");
  await mia.goto("/approvals");
  await expect(mia.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
  await expect(mia.getByRole("navigation", { name: "Main" }).first().locator("[data-count-badge]")).toBeVisible();

  const first = mia.getByRole("article", { name: "Leave request from Ben Carter" }).filter({ hasText: "15" }).filter({ hasText: "Nov" });
  await expect(first).toContainText("Balance after approval");
  await first.getByRole("button", { name: /^Approve/ }).click();
  await expect(mia.getByText("Approved Ben Carter's leave")).toBeVisible();

  const second = mia.getByRole("article", { name: "Leave request from Ben Carter" }).filter({ hasText: "22" }).filter({ hasText: "Nov" });
  await second.getByRole("button", { name: /^Reject/ }).click();
  await mia.getByRole("button", { name: "Reject request" }).click();
  await expect(mia.getByText("Say why you are rejecting this request")).toBeVisible();
  await mia.getByLabel("Reason").fill("Release week, please pick another date");
  await mia.getByRole("button", { name: "Reject request" }).click();
  await expect(mia.getByText("Rejected Ben Carter's leave")).toBeVisible();

  const ben = await newPage(browser, "ben@roster.test");
  await ben.goto("/leave?tab=closed");
  await expect(ben.getByRole("table")).toContainText("Rejected");
  await ben.getByRole("link", { name: /22/ }).first().click();
  await expect(ben.getByText("Release week, please pick another date").first()).toBeVisible();
  await mia.context().close();
  await ben.context().close();
});

test("a request withdrawn while the manager has it open: the manager sees what happened", async ({ browser }) => {
  await submitAs(browser, "2027-12-06", "2027-12-07");
  const mia = await newPage(browser, "mia@roster.test");
  await mia.goto("/approvals");
  const card = mia.getByRole("article", { name: "Leave request from Ben Carter" }).filter({ hasText: "6" }).filter({ hasText: "Dec" });
  await expect(card).toBeVisible();

  const ben = await newPage(browser, "ben@roster.test");
  await ben.goto("/leave?tab=pending");
  await ben.getByRole("link", { name: /Dec/ }).first().click();
  await ben.getByRole("button", { name: "Withdraw" }).click();
  await ben.getByRole("button", { name: "Withdraw request" }).click();
  await expect(ben.getByText("Request withdrawn").first()).toBeVisible();

  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(mia.getByRole("alert").filter({ hasText: /Already withdrawn/ })).toContainText("Already withdrawn at");
  await mia.context().close();
  await ben.context().close();
});

test("HR sees the full queue and the team tab; employees do not get approvals", async ({ browser }) => {
  const hana = await newPage(browser, "hana@roster.test");
  await hana.goto("/approvals?scope=all");
  await expect(hana.getByRole("link", { name: "Show only mine" })).toBeVisible();
  await hana.goto("/approvals?tab=team");
  await expect(hana.getByRole("table")).toBeVisible();
  await hana.context().close();

  const dana = await browser.newContext();
  const page = await dana.newPage();
  await signIn(page, "eli@roster.test");
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await dana.close();
});

test("approvals pass axe and fit at 390 px", async ({ browser }) => {
  const mia = await newPage(browser, "mia@roster.test");
  await mia.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/approvals", "/approvals?tab=team", "/"]) {
    await mia.goto(path);
    await expect(mia.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await mia.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await settled(mia);
    const results = await new AxeBuilder({ page: mia }).analyze();
    expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
  }
  await mia.context().close();
});
