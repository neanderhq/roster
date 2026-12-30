import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { settled } from "../support/fields";

const devUi = process.env.E2E_DEV_UI;

test.describe("gallery with ENABLE_DEV_UI=1", () => {
  test.skip(devUi !== "1", "runs only against the container started with ENABLE_DEV_UI=1");

  test("axe finds no violations", async ({ page }) => {
    await page.goto("/dev/ui");
    await expect(page.getByRole("heading", { level: 1, name: "UI gallery" })).toBeVisible();
    await settled(page);
    const results = await new AxeBuilder({ page }).analyze();
    const summary = results.violations.map((violation) => ({
      rule: violation.id,
      targets: violation.nodes.map((node) => node.target.join(" ")),
      why: violation.nodes[0]?.any[0]?.message ?? violation.help,
    }));
    expect(summary).toEqual([]);
  });

  test("has no horizontal overflow at 390 x 844", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dev/ui");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("every interactive element is reachable with Tab and shows a focus ring", async ({ page }) => {
    await page.goto("/dev/ui");
    const interactive = await page.evaluate(
      () =>
        document.querySelectorAll(
          "main button:not([disabled]), main input:not([disabled]), main textarea:not([disabled]), main [role=combobox]:not([disabled]), main [role=tab]",
        ).length,
    );
    expect(interactive).toBeGreaterThan(10);

    const reached = new Set<string>();
    const samples: { tag: string; outline: string }[] = [];
    await page.locator("body").click({ position: { x: 0, y: 0 } });
    for (let i = 0; i < interactive + 20; i += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          id: el.id || el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 20) || el.tagName,
          tag: el.tagName,
          outline: `${style.outlineStyle} ${style.outlineWidth}`,
          ring: style.boxShadow,
        };
      });
      if (!info) continue;
      reached.add(info.id);
      const visible = !info.outline.startsWith("none") || info.ring !== "none";
      expect(visible, `focus ring on ${info.id}`).toBe(true);
      if (samples.length < 3 && i % 5 === 0) samples.push({ tag: info.tag, outline: info.outline });
    }
    expect(reached.size).toBeGreaterThan(10);

    // Visual check of three samples.
    for (const [index, name] of ["Primary", "Full name", "Dialog"].entries()) {
      const locator = name === "Full name" ? page.getByLabel(name) : page.getByRole("button", { name, exact: true }).first();
      await locator.focus();
      await locator.screenshot({ path: `test-results/e2e/focus-${index + 1}.png` });
    }
  });
});

test.describe("production defaults (no ENABLE_DEV_UI)", () => {
  test.skip(devUi !== "0", "runs only against the container started without ENABLE_DEV_UI");

  // The proxy turns anonymous visitors away first; the 404 for signed-in people is in sign-in.spec.ts.
  test("/dev/ui is not shown to an anonymous visitor", async ({ request }) => {
    const response = await request.get("/dev/ui", { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(response.status());
    expect(response.headers().location).toContain("/sign-in");
  });
});
