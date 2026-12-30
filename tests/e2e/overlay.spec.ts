import { expect, test, type Locator, type Page } from "@playwright/test";
import { pickDate } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

let attempt = 0;
async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.51.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Roster-Test-Password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

for (const kind of ["mouse", "touch"] as const) {
  test.describe(kind, () => {
    test.use({ viewport: { width: 1180, height: 820 }, hasTouch: kind === "touch" });
    // Over the page's own links and rows, left of a drawer and above a window.
    const outside = (page: Page, x = 330, y = 230) => (kind === "touch" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    const still = async (page: Page, layer: Locator) => {
      await page.waitForTimeout(500);
      await expect(layer).toBeVisible();
    };

    test("a press on the page behind closes the drawer and opens nothing", async ({ page }) => {
      await signIn(page, "hana@roster.test");
      await page.goto("/directory");
      const link = page.getByRole("link", { name: "Ben Carter" }).first();
      const other = (await page.getByRole("table").getByRole("link").nth(1).boundingBox())!;
      await link.click();
      const profile = page.getByRole("dialog", { name: "Ben Carter" });
      await expect(profile).toBeVisible();

      // The window of the picture is the top layer, so only that one closes.
      // A file that cannot be used says so in that window.
      await profile.getByLabel("Picture file for Ben Carter").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from("no") });
      const picture = page.getByRole("dialog", { name: "Profile picture" });
      await expect(picture).toBeVisible();
      await page.waitForTimeout(400);
      await outside(page);
      await expect(picture).toBeHidden();
      await still(page, profile);

      // The press lands on another person's name.
      await outside(page, other.x + 8, other.y + other.height / 2);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/directory$/);
      await page.waitForTimeout(400);
      await expect(page).toHaveURL(/\/directory$/);

      await page.goto("/");
      await page.getByRole("button", { name: /left in/ }).first().click();
      await expect(page.getByRole("dialog", { name: /^Your balance/ })).toBeVisible();
      await page.waitForTimeout(400);
      await outside(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.locator('main a[href*="request="]').first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(400);
      await outside(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('main a[href*="request="]').first()).toBeFocused();
    });

    test("something typed is asked about first, and the question stays", async ({ page }) => {
      await signIn(page, "hana@roster.test");
      await page.goto("/directory?open=invite");
      const drawer = page.getByRole("dialog", { name: "Invite person" });
      await expect(drawer).toBeVisible();
      await page.waitForTimeout(400);
      await drawer.getByLabel("Name").fill("Tilda Berg");
      await outside(page);
      const question = page.getByRole("alertdialog", { name: "Discard what you entered?" });
      await expect(question).toBeVisible();
      await page.waitForTimeout(400);
      await outside(page, 300, 60);
      await still(page, question);
      await question.getByRole("button", { name: "Keep editing" }).click();
      await expect(drawer.getByLabel("Name")).toHaveValue("Tilda Berg");

      if (kind === "mouse") {
        // Selecting text from inside to outside is not a press outside.
        const box = (await drawer.getByLabel("Name").boundingBox())!;
        await page.mouse.move(box.x + 60, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(300, box.y, { steps: 5 });
        await page.mouse.up();
        await page.waitForTimeout(300);
        await expect(question).toHaveCount(0);
      }
      await outside(page);
      await question.getByRole("button", { name: "Discard" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await page.goto("/admin/departments");
      await page.getByRole("button", { name: /^Actions for/ }).first().click();
      await page.getByRole("menuitem", { name: "Rename" }).click();
      const rename = page.getByRole("dialog", { name: "Rename department" });
      await rename.getByLabel("Name").fill("Something else");
      await page.waitForTimeout(400);
      await outside(page, 300, 60);
      await question.getByRole("button", { name: "Discard" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("an open calendar closes alone, and nothing closes while it is sent", async ({ page }) => {
      await signIn(page, "ana@roster.test");
      await page.getByRole("link", { name: "Request leave" }).first().click();
      const form = page.getByRole("dialog", { name: "Request leave" });
      await expect(form).toBeVisible();
      await page.waitForTimeout(400);
      await form.getByRole("button", { name: /^Start date: / }).click();
      const calendar = page.getByRole("dialog", { name: "Start date", exact: true });
      await expect(calendar.getByRole("grid")).toBeVisible();
      await page.waitForTimeout(300);
      await outside(page, 300, 60);
      await expect(calendar).toBeHidden();
      await still(page, form);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);

      await pickDate(page, "Start date", kind === "mouse" ? "2027-08-24" : "2027-08-25");
      await expect(form.getByRole("button", { name: "Submit request" })).toBeEnabled();
      await page.route("**/*", async (route) => {
        if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 2500));
        await route.continue();
      });
      await form.getByRole("button", { name: "Submit request" }).click();
      await page.waitForTimeout(300);
      await outside(page, 300, 60);
      await page.keyboard.press("Escape");
      await still(page, form);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });

    test("the menu of a phone closes too", async ({ page }) => {
      await signIn(page, "ana@roster.test");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Open menu" }).click();
      const menu = page.getByRole("dialog", { name: "Workspace menu" });
      await expect(menu).toBeVisible();
      await page.waitForTimeout(400);
      const box = (await menu.boundingBox())!;
      expect(box.x + box.width).toBeLessThan(380);
      // With the person's menu open, the first press closes only that one.
      await menu.getByRole("button", { name: /^User menu for/ }).click();
      await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
      await page.waitForTimeout(400);
      await outside(page, 384, 500);
      await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeHidden();
      await expect(menu).toBeVisible();
      await outside(page, 384, 500);
      await expect(menu).toBeHidden();
      await expect(page).toHaveURL(/\/$/);
    });
  });
}
