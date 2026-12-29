import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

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
  { email: "hana@roster.test", name: "Hana", nav: ["Dashboard", "My leave", "Calendar", "Directory", "Approvals", "Staff", "Leave overview", "Balances"] },
];

for (const persona of PERSONAS) {
  test.describe(persona.email, () => {
    test("sees exactly their navigation items", async ({ page }) => {
      await signIn(page, persona.email);
      expect(await navItems(page)).toEqual(persona.nav);
    });

    test("axe finds no violations on the dashboard", async ({ page }) => {
      await signIn(page, persona.email);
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
  await expect(sections).toHaveText(["General", "Departments", "Holidays", "Import", "Exports", "Email", "Audit log"]);
  await sections.filter({ hasText: "Holidays" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Holidays" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Settings");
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
  expect([...reached].some((text) => text.includes("Staff"))).toBe(true);
  expect([...reached].some((text) => text.includes("Hana"))).toBe(true);
});

test("the mobile menu opens a sheet with the same items", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "hana@roster.test");
  // The button can be clicked before React has attached its handler, so retry the open.
  await expect(async () => {
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Staff" })).toBeVisible({ timeout: 1500 });
  }).toPass();
});

test("an unknown page shows the shared not-found page inside the shell", async ({ page }) => {
  await signIn(page, "ana@roster.test");
  await page.goto("/admin/staff");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
