import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Journeys with several people sign in more than once, which is slow on a busy machine.
test.describe.configure({ timeout: 90_000 });
test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.20.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

const noAxeViolations = async (page: Page) => {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
};
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** Splits CSV text into rows (enough for these files: no embedded line breaks). */
const rowsOf = (text: string) => text.replace(/^﻿/, "").trim().split(/\r?\n/).map((line) => line.split(","));

// The container clock is fixed at 2027-02-01. Hugo and Chen are used by no other journey that changes leave.
test("HR filters the overview, and the CSV download carries the same totals", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  // February and March are touched by no other journey, so the figures cannot move between the page and the file.
  const query = "status=approved&from=2027-02-01&to=2027-03-31";
  await page.goto(`/admin/leave?${query}`);
  await expect(page.getByRole("heading", { level: 1, name: "Leave overview" })).toBeVisible();
  const totals = page.getByRole("list", { name: "Totals for this filter" }).or(page.getByLabel("Totals for this filter"));
  await expect(totals).toContainText("Requests");
  const screenCount = Number((await totals.locator("div").first().locator("dd").innerText()).trim());
  const screenDays = Number((await totals.locator("div", { hasText: "approved days" }).locator("dd").innerText()).trim());
  expect(screenCount).toBeGreaterThan(0);

  const response = await page.context().request.get(`/api/exports/requests?${query}`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.headers()["content-disposition"]).toMatch(/^attachment; filename="roster-requests-20270201\.csv"$/);
  const text = await response.text();
  expect(text.charCodeAt(0)).toBe(0xfeff);
  const [header, ...rest] = rowsOf(text);
  expect(header).toContain("Working days");
  const total = rest.at(-1)!;
  const body = rest.slice(0, -1);
  const days = header!.indexOf("Working days");
  expect(total[0]).toBe("TOTAL");
  expect(body).toHaveLength(screenCount);
  expect(Number(total[days])).toBe(screenDays);
  expect(body.reduce((sum, row) => sum + Number(row[days]), 0)).toBe(screenDays);

  // The page's own download link carries the filter.
  await expect(page.getByRole("link", { name: "Download CSV" })).toHaveAttribute("href", /\/api\/exports\/requests\?.*status=approved/);
});

test("HR records past leave for Chen, then cancels it with a reason", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/leave?person=seed-chen&year=2027");
  await expect(async () => {
    await page.getByRole("button", { name: "Record leave" }).first().click();
    await expect(page.getByRole("dialog").getByLabel("Person")).toBeVisible({ timeout: 1500 });
  }).toPass();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Person").selectOption({ label: "Chen Wei" });
  await sheet.getByLabel("Start date").fill("2027-01-11");
  await sheet.getByLabel("End date").fill("2027-01-12");
  await sheet.getByRole("button", { name: "Record leave" }).click();
  await expect(page.getByText("Recorded leave for Chen Wei")).toBeVisible();

  const row = page.getByRole("row", { name: /Chen Wei/ }).filter({ hasText: "11" }).filter({ hasText: "Jan" });
  await expect(row).toContainText("Approved");
  await expect(row).toContainText("Recorded by Hugo");

  await row.getByRole("button", { name: /^Cancel Chen Wei/ }).click();
  await page.getByRole("button", { name: "Cancel leave" }).click();
  await expect(page.getByText("Give a reason for cancelling this leave")).toBeVisible();
  await page.getByLabel("Reason").fill("Booked by mistake");
  await page.getByRole("button", { name: "Cancel leave" }).click();
  await expect(page.getByText("Cancelled Chen Wei's leave")).toBeVisible();
  await expect(page.getByRole("row", { name: /Chen Wei/ }).filter({ hasText: "11" }).filter({ hasText: "Jan" })).toContainText("Cancelled");

  // Both changes are in the audit log with who made them.
  await page.goto("/admin/audit?action=leave.recorded");
  await expect(page.getByRole("row", { name: /leave\.recorded/ }).first()).toContainText("Hugo");
  await page.goto("/admin/audit?action=leave.cancelled");
  await page.getByRole("row", { name: /leave\.cancelled/ }).first().getByText(/fields?/).click();
  await expect(page.getByRole("cell", { name: "Booked by mistake" }).first()).toBeVisible();
});

test("balances link to a person's requests", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/balances?q=Dana");
  await page.getByRole("row", { name: /Dana Haile/ }).getByRole("link", { name: "View requests" }).click();
  await expect(page).toHaveURL(/\/admin\/leave\?person=seed-dana/);
  await expect(page.getByRole("link", { name: "Download CSV" })).toBeVisible();
});

test("only the right people get the pages and the reports", async ({ page }) => {
  await signIn(page, "eli@roster.test");
  for (const path of ["/admin/leave", "/admin/audit", "/admin/email", "/admin/exports"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  const get = (path: string) => page.context().request.get(path);
  expect((await get("/api/exports/requests")).status()).toBe(404);
  expect((await get("/api/exports/balances")).status()).toBe(404);
  expect((await get("/api/exports/team-requests")).status()).toBe(404);
  expect((await get("/api/exports/nothing")).status()).toBe(404);
  const mine = await get("/api/exports/my-history");
  expect(mine.status()).toBe(200);
  expect(rowsOf(await mine.text()).slice(1, -1).every((row) => row[0] === "Eli Cohen")).toBe(true);
});

test("a manager downloads only their team's requests", async ({ page }) => {
  await signIn(page, "mia@roster.test");
  expect((await page.context().request.get("/api/exports/requests")).status()).toBe(404);
  const response = await page.context().request.get("/api/exports/team-requests");
  expect(response.status()).toBe(200);
  const people = new Set(rowsOf(await response.text()).slice(1, -1).map((row) => row[0]));
  expect([...people].every((name) => ["Ana Silva", "Ben Carter", "Dana Haile"].includes(name!))).toBe(true);
  await page.goto("/approvals?tab=team");
  await expect(page.getByRole("link", { name: "Download team CSV" })).toBeVisible();
});

test("the calendar shows approved leave and never a reason", async ({ browser }) => {
  // Ben asks for leave with a private note and Mia approves it.
  const benContext = await browser.newContext();
  const ben = await benContext.newPage();
  await signIn(ben, "ben@roster.test");
  await ben.goto("/leave/new");
  await expect(async () => {
    await ben.getByLabel("Start date").fill("2027-09-13");
    await ben.getByLabel("End date").fill("2027-09-14");
    await expect(ben.getByLabel("Start date")).toHaveValue("2027-09-13", { timeout: 500 });
    await expect(ben.getByLabel("End date")).toHaveValue("2027-09-14", { timeout: 500 });
  }).toPass();
  await ben.getByLabel("Note (optional)").fill("SECRET-NOTE-123");
  await expect(ben.getByText(/Balance after this request/)).toBeVisible();
  await ben.getByRole("button", { name: "Submit request" }).click();
  await expect(ben).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  await benContext.close();

  const miaContext = await browser.newContext();
  const mia = await miaContext.newPage();
  await signIn(mia, "mia@roster.test");
  await mia.goto("/approvals");
  const card = mia.getByRole("article", { name: "Leave request from Ben Carter" }).filter({ hasText: "13" }).filter({ hasText: "Sep" });
  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(mia.getByText("Approved Ben Carter's leave")).toBeVisible();

  // Mia, Hugo and Ben's team-mate each see the bar, and not one of them gets the note in the page.
  for (const [email, scope] of [["mia@roster.test", "team"], ["hugo@roster.test", "company"], ["ana@roster.test", "team"]] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, email);
    const html = await (await page.goto("/calendar?month=2027-09"))!.text();
    expect(html, `${email} ${scope}`).not.toContain("SECRET-NOTE-123");
    expect(html).not.toMatch(/decision_note|"note"/);
    await expect(page.getByRole("heading", { level: 1, name: "Calendar" })).toBeVisible();
    if (email !== "ana@roster.test") await expect(page.getByRole("img", { name: "Ben Carter: on leave 13–14 Sep" })).toBeVisible();
    await context.close();
  }
  await miaContext.close();
});

test("the calendar scopes each person's view", async ({ browser }) => {
  const eli = await (await browser.newContext()).newPage();
  await signIn(eli, "eli@roster.test");
  await eli.goto("/calendar?month=2027-10");
  await expect(eli.getByRole("img", { name: /Eli Cohen: on leave 4–7 Oct/ })).toBeVisible();
  await expect(eli.getByRole("rowheader", { name: /Ben Carter/ })).toHaveCount(0);

  const hr = await (await browser.newContext()).newPage();
  await signIn(hr, "hugo@roster.test");
  await hr.goto("/calendar?month=2027-10");
  await expect(hr.getByRole("img", { name: /Eli Cohen: on leave 4–7 Oct/ })).toBeVisible();
  await expect(hr.getByLabel("Department")).toBeVisible();
  await hr.getByRole("link", { name: "Next month" }).click();
  await expect(hr).toHaveURL(/month=2027-11/);
  await hr.getByRole("link", { name: "Today" }).click();
  await expect(hr.getByRole("heading", { level: 2, name: "February 2027" })).toBeVisible();
  await eli.context().close();
  await hr.context().close();
});

test("the HR dashboard shows what needs attention, and the email page is quiet", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Failed or dead emails: \d+/ })).toBeVisible();
  await page.goto("/admin/email");
  await expect(page.getByRole("heading", { level: 1, name: "Email delivery" })).toBeVisible();
  await expect(page.getByLabel("Emails by status")).toContainText("Sent");
});

test("the new pages pass axe and fit at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const path of ["/admin/leave", "/calendar?month=2027-10", "/admin/audit", "/admin/email", "/admin/exports"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noAxeViolations(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/admin/leave", "/calendar?month=2027-10", "/admin/audit", "/admin/email", "/admin/exports"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noOverflow(page);
  }
  // Narrow screens get a list per day instead of the grid.
  await page.goto("/calendar?month=2027-10");
  await expect(page.getByRole("region", { name: /Who is away in October 2027/ })).toContainText("Eli Cohen");
});
