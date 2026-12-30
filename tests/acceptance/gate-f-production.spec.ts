import { expect, test } from "@playwright/test";
import { navFor, settingsFor } from "../../features/nav";
import { BASE_URL, noAxeViolations, noOverflow, pageAs, PASSWORD } from "./helpers";

test("security headers and session cookie flags", async ({ request }) => {
  for (const path of ["/sign-in", "/api/health"]) {
    const headers = (await request.get(path)).headers();
    if (path === "/sign-in") expect(headers["content-security-policy"]).toMatch(/script-src[^;]*'nonce-/);
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["strict-transport-security"], path).toContain("max-age=");
  }
  const signIn = await request.post("/api/auth/sign-in/email", {
    headers: { origin: BASE_URL, "x-forwarded-for": "203.21.8.1" },
    data: { email: "ben@roster.test", password: PASSWORD },
  });
  const cookie = signIn.headersArray().filter((header) => header.name.toLowerCase() === "set-cookie").map((header) => header.value).find((value) => /session_token=/.test(value));
  expect(cookie).toBeTruthy();
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  expect(cookie).toMatch(/Path=\//);
});

for (const [persona, role] of [["ana", "employee"], ["mia", "manager"], ["hana", "hr_admin"]] as const) {
  test(`every navigation page for ${persona} passes axe and fits at 390 px`, async ({ browser }) => {
    const page = await pageAs(browser, persona);
    const paths = [...navFor(role).flatMap((section) => section.items.map((item) => item.href)), ...settingsFor(role).flatMap((section) => section.items.map((item) => item.href))];
    for (const path of paths) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noAxeViolations(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noOverflow(page);
    }
    await page.context().close();
  });
}

test("keyboard only: skip link, navigation and a dialog that returns focus", async ({ browser }) => {
  const page = await pageAs(browser, "ben");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: /skip to (main )?content/i });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();

  // Tab from the top until "My leave" in the sidebar has focus, then open it.
  await page.goto("/");
  for (let step = 0; step < 15; step += 1) {
    await page.keyboard.press("Tab");
    if (await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "My leave", exact: true }).evaluate((node) => node === document.activeElement)) break;
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/leave$/);

  // A confirm dialog opened from the keyboard keeps focus inside and gives it back on Escape.
  await page.goto("/leave?tab=pending");
  await page.getByRole("link", { name: /Jun/ }).first().focus();
  await page.keyboard.press("Enter");
  const withdraw = page.getByRole("button", { name: "Withdraw" });
  await withdraw.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(withdraw).toBeFocused();
  await page.context().close();
});
