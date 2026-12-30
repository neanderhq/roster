import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { choose, pickDate, settled } from "../support/fields";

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

const noAxeViolations = async (page: Page, skip: string[] = []) => {
  await settled(page);
  const results = await new AxeBuilder({ page }).disableRules(skip).analyze();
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
  const screenCount = Number((await totals.locator("dd").first().innerText()).replace(/\D/g, ""));
  const screenDays = Number((await totals.locator("div", { hasText: "approved" }).locator("dd").innerText()).replace(/\D/g, ""));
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
  await choose(sheet, "Person", "Chen Wei");
  await pickDate(sheet, "Start date", "2027-01-11");
  await pickDate(sheet, "End date", "2027-01-12");
  await sheet.getByRole("button", { name: "Record leave" }).click();
  await expect(page.getByText("Recorded leave for Chen Wei")).toBeVisible();

  const row = page.getByRole("row", { name: /Chen Wei/ }).filter({ hasText: "11" }).filter({ hasText: "Jan" });
  await expect(row).toContainText("Approved");
  await expect(row).toContainText("Recorded by Hugo");

  await row.getByRole("button", { name: /^Actions for Chen Wei/ }).click();
  await page.getByRole("menuitem", { name: "Cancel leave" }).click();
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
  await expect(page.getByText(/changed to Booked by mistake/).first()).toBeVisible();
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
  await pickDate(ben, "Start date", "2027-09-13");
  await pickDate(ben, "End date", "2027-09-14");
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
    const html = await (await page.goto("/calendar?range=1w&from=2027-09-13"))!.text();
    expect(html, `${email} ${scope}`).not.toContain("SECRET-NOTE-123");
    expect(html).not.toMatch(/decision_note|"note"/);
    await expect(page.getByRole("heading", { level: 1, name: "Calendar" })).toBeVisible();
    // A team-mate sees that Ben is away, but has no request to open.
    await expect(page.getByRole(email === "ana@roster.test" ? "img" : "link", { name: "Ben Carter: on leave Mon 13 – Tue 14 Sep, 2 working days" })).toBeVisible();
    await context.close();
  }
  await miaContext.close();
});

test("the calendar scopes each person's view", async ({ browser }) => {
  const eli = await (await browser.newContext()).newPage();
  await signIn(eli, "eli@roster.test");
  await eli.goto("/calendar?range=1w&from=2027-10-04");
  const leave = { name: /^Eli Cohen: on leave Mon 4 – Thu 7 Oct/ };
  await expect(eli.getByRole("link", leave)).toBeVisible();
  await expect(eli.getByRole("rowheader", { name: /Ben Carter/ })).toHaveCount(0);

  const hr = await (await browser.newContext()).newPage();
  await signIn(hr, "hugo@roster.test");
  await hr.goto("/calendar?range=1w&from=2027-10-04");
  await expect(hr.getByRole("heading", { level: 2, name: "4 – 10 Oct 2027" })).toBeVisible();
  await expect(hr.getByLabel("Department")).toBeVisible();
  // Everyone away comes before everyone else.
  const away = await hr.locator("tbody tr").evaluateAll((rows) => rows.map((row) => row.querySelector("[data-leave]") !== null));
  const count = away.filter(Boolean).length;
  expect(count).toBeGreaterThan(0);
  expect(away.lastIndexOf(true)).toBe(count - 1);
  await hr.getByRole("link", leave).click();
  const drawer = hr.getByRole("dialog", { name: "Eli Cohen's leave request" });
  await expect(drawer).toContainText("Approved");
  await hr.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(hr).not.toHaveURL(/request=/);

  await hr.getByRole("link", { name: "Next week" }).click();
  await expect(hr).toHaveURL(/from=2027-10-11/);
  await hr.getByRole("link", { name: "Today" }).click();
  await expect(hr.getByRole("heading", { level: 2, name: "1 – 7 Feb 2027" })).toBeVisible();

  // The chosen range is kept for the next visit.
  await hr.getByRole("link", { name: "2 weeks" }).click();
  await expect(hr.getByRole("columnheader")).toHaveCount(15);
  await hr.goto("/calendar");
  await expect(hr.getByRole("heading", { level: 2, name: "1 – 14 Feb 2027" })).toBeVisible();

  await hr.goto("/calendar?range=1w&from=2027-10-04");
  await hr.getByRole("switch", { name: "Only people away" }).click();
  await expect(hr).toHaveURL(/away=1/);
  await expect(hr.getByRole("rowheader")).toHaveCount(count);
  await eli.context().close();
  await hr.context().close();
});

test("the HR dashboard shows what needs attention, and the email page is quiet", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  // Only what is above zero is listed, and the seed has no failed emails.
  await expect(page.getByRole("heading", { name: "Your leave" })).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: /failed email/ })).toHaveCount(0);
  await page.goto("/admin/email");
  await expect(page.getByRole("heading", { level: 2, name: "Email" })).toBeVisible();
  await expect(page.getByLabel("Emails by status")).toContainText("Sent");
});

test("a phone opens the calendar with three days", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1" });
  const page = await context.newPage();
  await signIn(page, "hugo@roster.test");
  await page.goto("/calendar");
  await expect(page.getByRole("columnheader")).toHaveCount(4);
  await noOverflow(page);
  await context.close();
});

test("the new pages pass axe and fit at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const path of ["/admin/leave", "/calendar?range=2w&from=2027-10-04", "/admin/audit", "/admin/email", "/admin/exports"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noAxeViolations(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/admin/leave", "/calendar?range=2w&from=2027-10-04", "/admin/audit", "/admin/email", "/admin/exports"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noOverflow(page);
  }
});

test("the settings beside the side panel keep every control in sight on medium-wide windows", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const path of ["/admin/audit", "/admin/email", "/admin/holidays", "/admin/departments"]) {
    for (const width of [768, 901, 1024, 1100, 1101]) {
      await page.setViewportSize({ width, height: 850 });
      await page.goto(path);
      await settled(page);
      const hidden = await page.locator("main").evaluate((main) => [...main.querySelectorAll("td, summary, td button, li button")]
        .filter((one) => one.checkVisibility())
        .filter((one) => {
          const edge = one.closest("[data-table-frame], [data-panel]")?.getBoundingClientRect().right ?? innerWidth;
          return one.getBoundingClientRect().right > Math.min(edge, innerWidth) + 1;
        }).map((one) => one.textContent));
      expect(hidden, `${path} at ${width}`).toEqual([]);
      const list = (await page.getByRole("navigation", { name: "Settings" }).boundingBox())!;
      const current = (await page.getByRole("navigation", { name: "Settings" }).locator('[aria-current="page"]').boundingBox())!;
      expect(list.height < 80).toBe(width <= 1100);
      expect(current.x >= list.x - 1 && current.x + current.width <= list.x + list.width + 1).toBe(true);
    }
  }
});

test("the directory keeps its views, filters and search in the same places on both views", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const width of [390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const places = [];
    for (const path of ["/directory", "/directory?view=chart"]) {
      await page.goto(path);
      await settled(page);
      const box = async (one: ReturnType<Page["locator"]>) => (await one.boundingBox())!;
      const views = await box(page.getByRole("navigation", { name: "Directory view" }).locator("[data-slide-track]"));
      const department = await box(page.getByRole("combobox", { name: /^Department/ }));
      const search = await box(page.getByLabel("Search directory"));
      if (width >= 768) expect(department.y).toBe(views.y);
      if (width >= 1280) expect(search.y).toBe(views.y);
      else expect(search.y).toBeGreaterThan(department.y);
      places.push({ views, department: width >= 768 ? department : null, search: width >= 768 ? search : null });
    }
    expect(places[1], `at ${width}`).toEqual(places[0]);
    await noOverflow(page);
  }
});

test("a page that is not for you answers 404 every time", async ({ page }) => {
  await signIn(page, "ben@roster.test");
  for (let time = 0; time < 5; time++)
    for (const path of ["/admin/audit", "/admin/balances", "/admin/settings"])
      expect((await page.context().request.get(path)).status(), path).toBe(404);
});

test("a slow page shows one beating logo, and it stands still for people who want no motion", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/");
  await settled(page);
  for (const motion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    let open = () => {};
    const gate = new Promise<void>((done) => { open = done; });
    const target = motion === "reduce" ? "Calendar" : "Balances";
    // The answers wait at the gate, so the page stays on its way.
    await page.route("**/*_rsc=*", async (route) => { await gate; await route.continue().catch(() => {}); });
    await page.getByRole("navigation").getByRole("link", { name: target, exact: true }).first().click();
    const heart = page.locator("[data-heart]");
    await expect(heart).toHaveCount(1);
    await expect(heart).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: `Loading ${target}` })).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Directory", exact: true }).first()).toBeVisible();
    const beats = await heart.evaluate((el) => el.getAnimations({ subtree: true }).length);
    expect(beats, motion).toBe(motion === "reduce" ? 0 : 3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    open();
    await expect(page.getByRole("heading", { level: 1, name: target })).toBeVisible();
    await expect(heart).toHaveCount(0);
    await page.unroute("**/*_rsc=*");
  }
});

test("rows of tabs never scroll up and down and show no scroll bar", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of ["/directory", "/approvals", "/leave", "/calendar", "/admin/audit"]) {
      await page.goto(path);
      await settled(page);
      const wrong = await page.locator("main nav").evaluateAll((rows) => rows
        .filter((row) => getComputedStyle(row).overflowX !== "visible")
        .filter((row) => row.scrollHeight > row.clientHeight || getComputedStyle(row).overflowY !== "hidden" || getComputedStyle(row).scrollbarWidth !== "none")
        .map((row) => row.getAttribute("aria-label")));
      expect(wrong, `${path} at ${width}`).toEqual([]);
    }
  }
});

/** Until React runs this control and has nothing left to set up. Menus only know the keyboard is in use from then on. */
const started = (control: Locator) => control.evaluate((element) => new Promise<void>((resolve) => {
  const look = () => (Object.keys(element).some((key) => key.startsWith("__reactProps")) ? requestIdleCallback(() => resolve()) : setTimeout(look, 20));
  look();
}));

test("HR ticks several statuses in one list, by keyboard and from an older address", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/leave?status=pending&status=approved");
  const filters = page.getByRole("search", { name: "Filter requests" });
  const status = filters.getByRole("button", { name: /^Status: / });
  await expect(status).toHaveText("2 statuses");
  await page.evaluate(() => ((window as unknown as { stayed: boolean }).stayed = true));

  await started(status);
  await status.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Status" });
  await expect(menu.getByRole("menuitemcheckbox", { name: "Pending" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(status).toHaveText("Approved");
  await expect(page).toHaveURL(/status=approved$/);
  for (const name of ["Approved", "Rejected"]) {
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitemcheckbox", { name })).toBeFocused();
  }
  await page.keyboard.press("Space");
  await expect(menu.getByRole("menuitemcheckbox", { name: "Rejected" })).toBeChecked();
  await expect(status).toHaveText("2 statuses");
  await expect(page.locator("main [aria-busy=true]")).toHaveCount(0);
  // An open menu stands outside the landmarks on purpose.
  await noAxeViolations(page, ["region"]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(status).toBeFocused();

  await status.click();
  await menu.getByRole("menuitem", { name: "Clear" }).click();
  await expect(status).toHaveText("All statuses");
  await expect(page).toHaveURL(/\/admin\/leave$/);
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
});

test("every column of the leave overview fits a normal window", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ["/admin/leave", "/admin/leave?status=approved", "/admin/leave?person=seed-chen"]) {
    await page.goto(path);
    const table = page.locator("[data-table-frame]");
    await expect(table).toBeVisible();
    // What the last cell holds ends inside the panel, with its usual space.
    const past = await table.evaluate((frame) => {
      const edge = frame.getBoundingClientRect().right;
      return [...frame.querySelectorAll("tr > :last-child")].filter((cell) => { const range = document.createRange(); range.selectNodeContents(cell); return range.getBoundingClientRect().right > edge - 16; }).length;
    });
    expect(past, path).toBe(0);
  }
});

test("a row of numbers fills its panel in even rows", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const [path, name, rows] of [
    ["/admin/leave", "Totals for this filter", { 1440: 1, 700: 2, 390: 3 }],
    ["/admin/email", "Emails by status", { 1440: 1, 700: 3, 390: 3 }],
    ["/directory/seed-ben", "Leave balance", { 1440: 1, 700: 1, 390: 1 }],
  ] as const) {
    await page.goto(path);
    const row = page.getByLabel(name, { exact: true });
    await expect(row).toBeVisible();
    for (const [width, expected] of Object.entries(rows)) {
      await page.setViewportSize({ width: Number(width), height: 900 });
      const seen = await row.evaluate((list) => {
        const panel = list.parentElement!.getBoundingClientRect();
        const lines = Map.groupBy([...list.children].map((cell) => cell.getBoundingClientRect()), (box) => Math.round(box.top));
        return { rows: lines.size, full: [...lines.values()].every((line) => Math.abs(line.at(-1)!.right - panel.right) <= 1.5 && Math.abs(line[0]!.left - panel.left) <= 1.5) };
      });
      expect(seen, `${path} at ${width}`).toEqual({ rows: expected, full: true });
      await noOverflow(page);
    }
  }
});
