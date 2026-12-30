import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { pickDate, settled } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.21" } });

const PASSWORD = "Roster-Test-Password-1";

let attempt = 0;

async function signIn(page: Page, email: string) {
  // Sign-in is limited to 5 a minute per address, so every sign-in uses its own. The worker index and the
  // attempt are separate octets, so a restarted worker can never push an address past 255.
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.14.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

/** Visible links in the main navigation. Update when a later phase flips a flag in features/nav.ts. */
async function navItems(page: Page): Promise<string[]> {
  // Count badges are not part of a link's label.
  return page.getByRole("navigation", { name: "Main" }).first().getByRole("link").evaluateAll((links) =>
    links.map((link) => {
      const clone = link.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("[data-count-badge]").forEach((badge) => badge.remove());
      return (clone.textContent ?? "").trim();
    }),
  );
}

const PERSONAS = [
  { email: "ana@roster.test", name: "Ana Silva", nav: ["Dashboard", "My leave", "Calendar", "Directory"] },
  { email: "mia@roster.test", name: "Mia", nav: ["Dashboard", "My leave", "Calendar", "Directory", "Approvals"] },
  { email: "hana@roster.test", name: "Hana", nav: ["Dashboard", "My leave", "Calendar", "Directory", "Approvals", "Leave overview", "Balances"] },
];

for (const persona of PERSONAS) {
  test.describe(persona.email, () => {
    test("sees exactly their navigation items", async ({ page }) => {
      await signIn(page, persona.email);
      expect(await navItems(page)).toEqual(persona.nav);
    });

    test("axe finds no violations on the dashboard", async ({ page }) => {
      await signIn(page, persona.email);
      await settled(page);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
    });

    test("has no horizontal overflow at 390 px", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn(page, persona.email);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
}

test("HR reaches every set-up page from Settings", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.getByRole("navigation", { name: "Manage" }).getByRole("link", { name: "Settings" }).click();
  const sections = page.getByRole("navigation", { name: "Settings" }).getByRole("link");
  await expect(sections).toHaveText(["Profile", "Password", "Appearance", "General", "Departments", "Holidays", "Exports", "Email", "Audit log"]);
  // Every entry has its own icon, 16 px and hidden from screen readers.
  const icons = await sections.evaluateAll((links) => links.map((link) => { const icon = link.querySelector("svg[aria-hidden=true]")!; return [icon.getBoundingClientRect().width, icon.innerHTML] as const; }));
  expect(icons.every(([width]) => width === 16)).toBe(true);
  expect(new Set(icons.map(([, shape]) => shape)).size).toBe(icons.length);
  await sections.filter({ hasText: "Holidays" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Holidays" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  // The list starts level with its section and stays in view while that one scrolls.
  await settled(page);
  const list = page.getByRole("navigation", { name: "Settings" });
  const top = async () => (await list.boundingBox())!.y;
  expect(Math.abs((await top()) - (await page.getByRole("heading", { level: 2, name: "Holidays" }).boundingBox())!.y)).toBeLessThan(4);
  await sections.filter({ hasText: "Audit log" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Audit log" })).toBeVisible();
  await settled(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.evaluate(() => scrollTo(0, 200));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  await expect.poll(top).toBe(77);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Settings");
});

for (const persona of PERSONAS) {
  test(`${persona.email} finds their profile, password and theme in Settings`, async ({ page }) => {
    await signIn(page, persona.email);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.locator("main")).toContainText(persona.email);
    const you = page.getByRole("navigation", { name: "Settings" }).getByRole("group", { name: "You" });
    await you.getByRole("link", { name: "Password" }).click();
    await page.getByLabel("Current password", { exact: true }).fill("not-the-password-1");
    await page.getByLabel("New password", { exact: true }).fill("Another-Test-Password-1");
    await page.getByLabel("Confirm new password", { exact: true }).fill("Another-Test-Password-1");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveText("Your current password is incorrect");
    await settled(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await you.getByRole("link", { name: "Appearance" }).click();
    await page.getByRole("radio", { name: /^Dark/ }).check();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.reload();
    await expect(page.getByRole("radio", { name: /^Dark/ })).toBeChecked();
    await settled(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("radio", { name: /^Same as this device/ }).check();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });
}

test("moving around changes only the content, never the document or the shell", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url());
  });
  await page.evaluate(() => {
    for (const part of document.querySelectorAll("[data-app-sidebar], header")) (part as HTMLElement).dataset.kept = "";
  });
  const kept = page.locator("[data-kept]");
  const count = await kept.count();
  expect(count).toBeGreaterThan(1);

  for (const name of ["My leave", "Directory", "Balances", "Settings"]) {
    await page.locator("[data-app-sidebar]").getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(kept).toHaveCount(count);
  }
  await page.locator("[data-app-sidebar]").getByRole("link", { name: "My leave", exact: true }).click();
  await page.getByRole("navigation", { name: "Filter by status" }).getByRole("link", { name: "Past" }).click();
  await expect(page).toHaveURL(/tab=past/);
  await expect(kept).toHaveCount(count);
  expect(documents).toEqual([]);
});

test("requesting leave opens over the page and asks before losing what was picked", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.getByRole("link", { name: "Request leave" }).first().click();
  const drawer = page.getByRole("dialog", { name: "Request leave" });
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/\/leave\/new$/);
  await expect(page.getByText("Hello, Hana")).toBeVisible();
  await pickDate(drawer, "Start date", "2027-03-15");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(drawer.getByRole("button", { name: /^Start date: Mon 15 Mar 2027/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
});

test("keyboard only: skip link, navigation, user menu and main content are reachable", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();

  const reached = new Set<string>();
  await page.goto("/");
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press("Tab");
    reached.add(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""));
  }
  expect([...reached].some((text) => text.includes("Dashboard"))).toBe(true);
  expect([...reached].some((text) => text.includes("Balances"))).toBe(true);
  expect([...reached].some((text) => text.includes("Hana"))).toBe(true);
});

test("the mobile menu opens a sheet with the same items", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "hana@roster.test");
  // The button can be clicked before React has attached its handler, so retry the open.
  await expect(async () => {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Balances" })).toBeVisible({ timeout: 1500 });
  }).toPass();
});

test("an unknown page shows the shared not-found page inside the shell", async ({ page }) => {
  await signIn(page, "ana@roster.test");
  await page.goto("/admin/staff");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
