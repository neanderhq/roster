import { expect, type Locator, type Page } from "@playwright/test";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pageOf = (scope: Page | Locator): Page => ("page" in scope ? scope.page() : scope);

/** Picks a day (YYYY-MM-DD) in the app's own calendar. Repeats until the page answers clicks. */
export async function pickDate(scope: Page | Locator, label: string, day: string) {
  const page = pageOf(scope);
  const field = scope.getByRole("button", { name: new RegExp(`^${label}: `) });
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const calendar = page.getByRole("dialog", { name: label, exact: true });
  await expect(async () => {
    if ((await field.getAttribute("data-date")) === day) return;
    if (!(await calendar.isVisible())) await field.click({ timeout: 2000 });
    const grid = calendar.getByRole("grid");
    await expect(grid).toBeVisible({ timeout: 2000 });
    for (let step = 0; step < 36; step += 1) {
      const [name, shownYear] = ((await grid.getAttribute("aria-label")) ?? "").split(" ") as [string, string];
      const distance = (year - Number(shownYear)) * 12 + (month - 1 - MONTHS.indexOf(name));
      if (distance === 0) break;
      await calendar.getByRole("button", { name: distance > 0 ? "Go to the Next Month" : "Go to the Previous Month" }).click({ timeout: 2000 });
    }
    await calendar.getByRole("button", { name: new RegExp(` ${date} ${MONTHS[month - 1]} ${year}$`) }).click({ timeout: 2000 });
    await expect(field).toHaveAttribute("data-date", day, { timeout: 2000 });
  }).toPass();
  // While it closes, Escape would still reach it instead of the window behind.
  await expect(calendar).toBeHidden();
}

/** Waits until the page has replaced its loading shape and nothing fades or slides any more, so colours are measured as people see them. */
export async function settled(page: Page) {
  await page.waitForFunction(() =>
    !document.querySelector("[data-page-loader]") && document.getAnimations().every((animation) => animation.playState === "finished" || animation.effect?.getTiming().iterations === Infinity),
  );
}

/** Picks one entry of the app's own list. */
export async function choose(scope: Page | Locator, label: string, option: string) {
  const field = scope.getByRole("combobox", { name: label });
  await expect(async () => {
    // A person is shown with their initials before the name.
    if ((await field.innerText()).trim().endsWith(option)) return;
    await field.click({ timeout: 2000 });
    await pageOf(scope).getByRole("option", { name: new RegExp(`^${option.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|\\s)`) }).first().click({ timeout: 2000 });
    await expect(field).toContainText(option, { timeout: 2000 });
  }).toPass();
}
