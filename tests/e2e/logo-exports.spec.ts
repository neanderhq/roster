import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

let attempt = 0;
async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.23.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Roster-Test-Password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

/** A picture drawn by the browser under test, as the given type. */
async function drawn(page: Page, type: string, side = 1200): Promise<Buffer> {
  const data = await page.evaluate(
    ({ type, side }) => {
      const canvas = document.createElement("canvas");
      canvas.width = side;
      canvas.height = side / 2;
      const pen = canvas.getContext("2d")!;
      pen.fillStyle = "#1d4ed8";
      pen.fillRect(0, 0, side, side / 2);
      return canvas.toDataURL(type);
    },
    { type, side },
  );
  return Buffer.from(data.slice(data.indexOf(",") + 1), "base64");
}

test("HR uploads, replaces and removes the logo, and everyone sees it", async ({ page, browser }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/settings");
  const group = page.getByRole("group", { name: "Logo" });
  const choose = (name: string, mimeType: string, buffer: Buffer) => group.getByLabel("Logo file").setInputFiles({ name, mimeType, buffer });

  // Without a logo the letter itself asks for the file.
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), group.getByRole("button", { name: "Add logo" }).click()]);
  await chooser.setFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("this is not a picture") });
  await expect(group.getByRole("alert")).toHaveText("This file can't be opened as a picture. Choose a PNG, JPG or WebP file.");
  await expect(group.getByRole("button", { name: "Save logo" })).toHaveCount(0);
  await expect(group.getByRole("img")).toHaveCount(0);

  // A file with something after its last byte is still a good picture.
  await choose("logo.jpg", "image/jpeg", Buffer.concat([await drawn(page, "image/jpeg"), Buffer.from("\n")]));
  await expect(group.getByAltText("Preview of the new logo")).toBeVisible();
  await expect(group.getByRole("alert")).toHaveCount(0);
  await group.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Logo saved")).toBeVisible();

  // So is one whose name says something else than its content.
  await choose("logo.jpg", "image/jpeg", await drawn(page, "image/webp", 300));
  await group.getByRole("button", { name: "Save logo" }).click();
  await expect(group.getByRole("button", { name: "Change logo" })).toBeFocused();
  const inPanel = page.locator("[data-app-sidebar] img[src^='/api/logo']").first();
  await expect(inPanel).toBeVisible();
  await expect.poll(() => inPanel.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([300, 150]);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/sign-in");
  await expect(visitor.locator("[data-ui='auth-brand'] img")).toBeVisible();
  await visitor.context().close();

  await page.keyboard.press("Enter");
  const [other] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("menuitem", { name: "Choose another" }).click()]);
  await other.setFiles({ name: "logo.png", mimeType: "image/png", buffer: await drawn(page, "image/png", 200) });
  await group.getByRole("button", { name: "Cancel" }).click();
  await expect(group.getByRole("button", { name: "Change logo" })).toBeFocused();
  await expect(inPanel).toBeVisible();
  await group.getByRole("button", { name: "Change logo" }).click();
  await page.getByRole("menuitem", { name: "Remove logo" }).click();
  await expect(page.getByText("Logo removed")).toBeVisible();
  await expect(inPanel).toHaveCount(0);
  await expect(group.getByRole("button", { name: "Add logo" })).toBeFocused();
});

test("HR downloads the balances of the people they choose", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/exports");
  const form = page.locator("form[action='/api/exports/balances']");
  await expect(form.getByRole("button", { name: "Download all balances" })).toBeVisible();
  await form.getByRole("button", { name: "Employees: All employees" }).click();
  const search = page.getByRole("combobox", { name: "Find an employee" });
  await search.fill("ben cart");
  await expect(page.getByRole("option")).toHaveCount(1);
  await search.press("Enter");
  await search.fill("eli cohen");
  await page.getByRole("option", { name: "Eli Cohen" }).click();
  await search.press("Escape");
  await expect(form.getByRole("list", { name: "Chosen employees" })).toContainText("Ben Carter");

  const download = page.waitForEvent("download");
  await form.getByRole("button", { name: "Download 2 balances" }).click();
  const stream = await (await download).createReadStream();
  let text = "";
  for await (const part of stream) text += part;
  const lines = text.trim().split(/\r?\n/);
  expect(lines).toHaveLength(4);
  expect(text).toContain("Ben Carter");
  expect(text).toContain("Eli Cohen");

  await form.getByRole("button", { name: "Remove Ben Carter" }).click();
  await expect(form.getByRole("button", { name: "Download 1 balance", exact: true })).toBeVisible();
  await form.getByRole("button", { name: "All employees" }).last().click();
  await expect(form.getByRole("button", { name: "Download all balances" })).toBeVisible();
});
