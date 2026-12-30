import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const APP = "Neander Employee Directory & Leave";
let attempt = 0;
async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.41.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Roster-Test-Password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}
const titled = (page: Page, title: string | RegExp) => expect(page).toHaveTitle(typeof title === "string" ? `${title} · ${APP}` : title);

test("every page says its own name and the app's in the browser tab", async ({ page }) => {
  test.slow();
  for (const [path, title] of [["/sign-in", "Sign in"], ["/forgot-password", "Forgot password"], ["/reset-password", "Reset password"], ["/invite/not-a-real-token", "Accept invitation"]] as const) {
    await page.goto(path);
    await titled(page, title);
  }
  await signIn(page, "hana@roster.test");
  for (const [path, title] of [
    ["/", "Dashboard"], ["/leave", "My leave"], ["/leave/new", "Request leave"], ["/calendar", "Calendar"], ["/directory", "Directory"], ["/directory?view=chart", "Directory"],
    ["/approvals", "Approvals"], ["/admin/leave", "Leave overview"], ["/admin/balances", "Balances"], ["/admin/settings", "General"], ["/admin/departments", "Departments"],
    ["/settings/profile", "Profile"], ["/settings/password", "Password"], ["/settings/appearance", "Appearance"], ["/admin/holidays", "Holidays"], ["/admin/exports", "Exports"], ["/admin/email", "Email"], ["/admin/audit", "Audit log"], ["/directory/seed-ben", "Ben Carter"],
    ["/nowhere/at-all", "Page not found"], ["/directory/nobody", "Page not found"],
  ] as const) {
    await page.goto(path);
    await titled(page, title);
  }
});

test("the tab follows the menu, drawers, Back and Forward", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  const menu = page.getByRole("navigation", { name: "Main navigation" });
  await titled(page, "Dashboard");
  await menu.getByRole("link", { name: "Directory" }).click();
  await titled(page, "Directory");
  await page.getByRole("link", { name: "Ben Carter" }).first().click();
  await expect(page.getByRole("dialog", { name: "Ben Carter" })).toBeVisible();
  await titled(page, "Ben Carter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await titled(page, "Directory");
  await page.goBack();
  await titled(page, "Dashboard");
  await page.goForward();
  await titled(page, "Directory");
});

test("the loading logo leaves when its page arrives at the same moment", async ({ page }) => {
  // The wait before the logo ends exactly when the page has arrived: run it at the moment it is called off.
  await page.addInitScript(() => {
    const waits = new Map<unknown, () => void>();
    const [set, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)];
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
      const id = set(run, ms, ...rest);
      if (ms === 120) waits.set(id, run);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      const run = waits.get(id);
      waits.delete(id);
      clear(id);
      run?.();
    }) as typeof window.clearTimeout;
  });
  await signIn(page, "hana@roster.test");
  const menu = page.getByRole("navigation", { name: "Main navigation" });
  for (const [link, title] of [["Directory", "Directory"], ["Dashboard", "Dashboard"], ["Directory", "Directory"]] as const) {
    await menu.getByRole("link", { name: link }).click();
    await titled(page, title);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/^Loading /)).toHaveCount(0);
  }
});

test("clicking the page you are on calls off a slow one", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  const menu = page.getByRole("navigation", { name: "Main navigation" });
  await page.route(/\/approvals\?/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue().catch(() => undefined);
  });
  await menu.getByRole("link", { name: "Approvals" }).click();
  await expect(page.getByText("Loading Approvals")).toBeAttached();
  await menu.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByText("Loading Approvals")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
});

test("a request names itself only to people who may see it", async ({ browser }) => {
  const open = async (email: string) => {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, email);
    return page;
  };
  const mia = await open("mia@roster.test");
  await mia.goto("/");
  await mia.locator('main a[href*="request="]').first().click();
  await expect(mia.getByRole("dialog")).toBeVisible();
  await titled(mia, /^\S.+, .*\d.* · Neander Employee Directory & Leave$/);
  const id = new URL(mia.url()).searchParams.get("request")!;
  await mia.keyboard.press("Escape");
  await titled(mia, "Dashboard");
  await mia.goto(`/leave/${id}`);
  await titled(mia, /^\S.+, .*\d.* · Neander Employee Directory & Leave$/);

  const eli = await open("eli@roster.test");
  await eli.goto(`/calendar?request=${id}`);
  await titled(eli, "Calendar");
  await eli.goto(`/leave/${id}`);
  await titled(eli, "Page not found");
});
