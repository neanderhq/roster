import { expect, test } from "@playwright/test";

test.skip(process.env.E2E_AUTH !== "1", "needs the app with its database");

test("signed-out pages declare the app's icons, and they load without signing in", async ({ page, request }) => {
  for (const path of ["/sign-in", "/setup", "/forgot-password", "/reset-password", "/invite/unknown", "/no-such-page"]) {
    await page.goto(path);
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"][sizes="any"]')).toHaveCount(1);
    await expect(page.locator('link[rel="icon"][type="image/png"]')).toHaveCount(3);
    await expect(page.locator('link[rel="apple-touch-icon"][sizes="180x180"]')).toHaveCount(1);
  }
  for (const path of ["/favicon.ico", "/icon.svg", "/icon-16.png", "/icon-32.png", "/icon-48.png", "/apple-touch-icon.png"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toMatch(/^image\//);
  }
});
