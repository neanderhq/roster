import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

let attempt = 0;
async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.29.${test.info().workerIndex % 250}.${attempt}` });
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

/** A picture drawn by the browser under test: left half red, right half blue. */
async function drawn(page: Page, type: string, width: number, height: number): Promise<Buffer> {
  const data = await page.evaluate(
    ({ type, width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const pen = canvas.getContext("2d")!;
      pen.fillStyle = "#dc2626";
      pen.fillRect(0, 0, width, height);
      pen.fillStyle = "#1d4ed8";
      pen.fillRect(width / 2, 0, width / 2, height);
      return canvas.toDataURL(type);
    },
    { type, width, height },
  );
  return Buffer.from(data.slice(data.indexOf(",") + 1), "base64");
}

test("a person opens over the filtered list, another takes their place, and the address works", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/directory?q=Silva");
  await page.getByRole("link", { name: "Ana Silva" }).click();
  const ana = page.getByRole("dialog", { name: "Ana Silva" });
  await expect(ana.getByRole("heading", { name: "Work" })).toBeVisible();
  await expect(page).toHaveURL(/\/directory\/seed-ana$/);
  await expect(page.locator("main").getByRole("table", { includeHidden: true })).toBeVisible();
  await expect(page.getByLabel("Search directory")).toHaveValue("Silva");
  await expect(ana.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
  await noAxeViolations(page);

  // The manager takes the place of the first person, with a way back.
  await ana.getByRole("link", { name: "Mia Okafor" }).click();
  const mia = page.getByRole("dialog", { name: "Mia Okafor" });
  await expect(mia).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await mia.getByRole("button", { name: "Back", exact: true }).click();
  await expect(ana).toBeVisible();
  await ana.getByRole("link", { name: "Mia Okafor" }).click();
  await expect(mia).toBeVisible();

  // Closing goes back to the list, however many people were opened.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/directory\?q=Silva$/);
  await expect(page.getByRole("link", { name: "Ana Silva" })).toBeFocused();

  // Reload shows the full page with the same content.
  await page.getByRole("link", { name: "Ana Silva" }).click();
  await expect(ana).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Ana Silva" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("main").getByRole("heading", { name: "Work" })).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/directory?q=Silva");
  await page.getByRole("link", { name: "Ana Silva" }).click();
  await expect(ana).toBeVisible();
  await noOverflow(page);
});

test("editing stays in the same drawer and asks before anything typed is lost", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/directory?q=Chen");
  await page.getByRole("row").nth(1).getByRole("link").click();
  const profile = page.getByRole("dialog");
  await profile.getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Edit person" });
  await expect(form).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await form.getByLabel("Job title").fill("Something else");
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog", { name: "Discard what you entered?" });
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expect(form.getByLabel("Job title")).toHaveValue("Something else");
  await page.keyboard.press("Escape");
  await question.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/directory\?q=Chen$/);
});

test("a person opened from a leave request takes its place, and Back brings the request back", async ({ page }) => {
  await signIn(page, "mia@roster.test");
  await page.locator('a[href^="/?request="]').first().click();
  const request = page.getByRole("dialog", { name: /leave request$/ });
  await expect(request).toBeVisible();
  await request.locator('a[href^="/directory/"]').click();
  await expect(page).toHaveURL(/\/directory\/[^/]+$/);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Work" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Back", exact: true }).click();
  await expect(request).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
});

test("someone adds, replaces and removes their own picture, and only people who are signed in see it", async ({ page, browser }) => {
  await signIn(page, "ben@roster.test");
  await page.goto("/account");
  const add = page.getByRole("button", { name: "Add picture of Ben Carter" });
  const box = page.getByRole("dialog", { name: "Profile picture" });
  /** The picture itself asks for the file, by mouse and by keyboard. */
  const start = async (name: string, mimeType: string, buffer: Buffer, press = () => add.click()) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), press()]);
    await chooser.setFiles({ name, mimeType, buffer });
  };
  const choose = (name: string, mimeType: string, buffer: Buffer) => box.getByLabel("Picture file", { exact: true }).setInputFiles({ name, mimeType, buffer });

  // A chooser that is closed again changes nothing.
  await Promise.all([page.waitForEvent("filechooser"), add.click()]);
  await expect(box).toHaveCount(0);
  await add.focus();
  await start("me.png", "image/png", Buffer.from("this is not a picture"), () => page.keyboard.press("Space"));
  await expect(box.getByRole("alert")).toHaveText("This file can't be opened as a picture. Choose a PNG, JPG or WebP file.");
  await expect(box.getByRole("button", { name: "Choose another" })).toBeFocused();
  await choose("me.png", "image/png", Buffer.alloc(21 * 1024 * 1024));
  await expect(box.getByRole("alert")).toHaveText("This file is larger than 20 MB. Choose a smaller picture.");

  await choose("me.webp", "image/webp", await drawn(page, "image/webp", 1600, 600));
  await expect(box.getByRole("img", { name: /^New picture of Ben Carter/ })).toBeFocused();
  await noAxeViolations(page);
  // Nothing saved yet: removing only drops the chosen file, and another can be chosen without cancelling.
  await box.getByRole("button", { name: "Remove picture" }).click();
  await expect(box).toBeHidden();
  await expect(add).toBeFocused();
  await start("me.webp", "image/webp", await drawn(page, "image/webp", 1600, 600), () => page.keyboard.press("Enter"));
  await expect(box.getByRole("img", { name: /^New picture of Ben Carter/ })).toBeFocused();
  await expect(box.getByRole("button", { name: "Choose another" })).toBeEnabled();
  await choose("me.png", "image/png", Buffer.from("this is not a picture"));
  await expect(box.getByRole("alert")).toBeVisible();
  await expect(box.getByRole("img", { name: /^New picture of Ben Carter/ })).toBeVisible();
  await page.keyboard.press("+");
  await expect(box.getByRole("button", { name: "Smaller" })).toBeEnabled();
  await box.getByRole("button", { name: "Save picture" }).click();
  await expect(page.getByText("Picture saved")).toBeVisible();
  await expect(box).toBeHidden();
  await expect(page.getByRole("button", { name: "Change picture of Ben Carter" })).toBeFocused();

  const small = page.locator("[data-app-sidebar] img[src^='/api/avatar/seed-ben']").first();
  await expect(small).toBeVisible();
  await expect.poll(() => small.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([256, 256]);
  const address = (await small.getAttribute("src"))!;

  const visitor = await (await browser.newContext()).newPage();
  const answer = await visitor.request.get(address, { maxRedirects: 0 });
  expect(answer.status()).not.toBe(200);
  await visitor.context().close();

  // The manager sees it and has no button for it.
  const mia = await (await browser.newContext()).newPage();
  await signIn(mia, "mia@roster.test");
  await mia.goto("/directory/seed-ben");
  await expect(mia.locator("main img[src^='/api/avatar/seed-ben']").first()).toBeVisible();
  await expect(mia.getByRole("button", { name: /picture of Ben/ })).toHaveCount(0);
  await mia.context().close();

  await page.getByRole("button", { name: "Change picture of Ben Carter" }).click();
  await choose("me.jpg", "image/jpeg", await drawn(page, "image/jpeg", 300, 900));
  await box.getByRole("button", { name: "Save picture" }).click();
  await expect(box).toBeHidden();
  await expect(small).not.toHaveAttribute("src", address);
  await page.getByRole("button", { name: "Change picture of Ben Carter" }).click();
  // Cancel keeps the saved picture; removing in the second step takes that one away too.
  await choose("me.png", "image/png", await drawn(page, "image/png", 400, 400));
  await box.getByRole("button", { name: "Cancel" }).click();
  await expect(box.getByRole("button", { name: "Choose another" })).toBeFocused();
  await expect(small).toBeVisible();
  await choose("me.png", "image/png", await drawn(page, "image/png", 400, 400));
  await box.getByRole("button", { name: "Remove picture" }).click();
  await expect(page.getByText("Picture removed")).toBeVisible();
  await expect(small).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("the picture shows a camera under the mouse and the keyboard, and always on a touch screen", async ({ page, browser }) => {
  await signIn(page, "ben@roster.test");
  const own = page.getByRole("button", { name: /picture of Ben Carter$/ });
  const layer = own.locator("[data-picture-layer]");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/settings/profile");
    await settled(page);
    await page.mouse.move(5, 5);
    await expect(layer).toHaveCSS("opacity", "0");
    await expect(own.locator("[data-picture-badge]")).toBeHidden();
    const rest = await own.boundingBox();
    await own.hover();
    await expect(layer).toHaveCSS("opacity", "1");
    expect(await own.boundingBox()).toEqual(rest);
    await noAxeViolations(page);
    await page.mouse.move(5, 5);
    await expect(layer).toHaveCSS("opacity", "0");
    await page.keyboard.press("Tab");
    await own.focus();
    await expect(layer).toHaveCSS("opacity", "1");
  }

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await signIn(phone, "ben@roster.test");
  await phone.goto("/settings/profile");
  const touch = phone.getByRole("button", { name: /picture of Ben Carter$/ });
  await expect(touch.locator("[data-picture-badge]")).toBeVisible();
  const box = (await touch.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await noOverflow(phone);
  await noAxeViolations(phone);
  await phone.context().close();
});
