import { expect, test, type Page } from "@playwright/test";
import { count, pageAs } from "./helpers";

test.describe.configure({ mode: "serial" });

const FIXTURES = "tests/fixtures/imports";
type Counts = Record<"create" | "update" | "unchanged" | "error", number>;

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Import people" });

async function preview(page: Page, file: string): Promise<Counts> {
  await page.goto("/directory?open=import");
  const dialog = dialogOf(page);
  await dialog.getByLabel("CSV file").setInputFiles(`${FIXTURES}/${file}`);
  await expect(dialog.getByRole("button", { name: "Back" })).toBeVisible();
  const text = await dialog.getByRole("status").innerText();
  const number = (pattern: RegExp) => Number(pattern.exec(text)?.[1] ?? 0);
  return { create: number(/(\d+) new/), update: number(/(\d+) changed/), unchanged: number(/(\d+) (?:person|people) already/), error: number(/(\d+) problems?/) };
}

async function apply(page: Page, { create, update }: Counts) {
  await dialogOf(page).getByRole("button", { name: /^(Add|Change) / }).click();
  await expect(dialogOf(page)).toBeHidden({ timeout: 60_000 });
  const said = [create ? `${create} ${create === 1 ? "person" : "people"} added` : "", update ? `${update} changed` : ""].filter(Boolean).join(", ");
  await expect(page.getByText(said)).toBeVisible();
}

const imported = () => count("SELECT count(*) FROM \"user\" WHERE email LIKE '%@roster.import.test' OR email LIKE 'new.person_@roster.test'");
const duplicates = () => count("SELECT count(*) FROM (SELECT lower(email) FROM \"user\" GROUP BY 1 HAVING count(*) > 1) d");

test("the clean 100, the update copy and the error file: preview equals applied, no duplicates, errors apply nothing", async ({ browser }) => {
  const hana = await pageAs(browser, "hana");

  const clean = await preview(hana, "clean-100.csv");
  expect(clean).toEqual({ create: 100, update: 0, unchanged: 0, error: 0 });
  await apply(hana, clean);
  expect(await imported()).toBe(100);
  expect(await count("SELECT count(*) FROM staff s JOIN \"user\" u ON u.id = s.user_id WHERE u.email LIKE '%@roster.import.test' AND s.status = 'invited'")).toBe(100);

  const update = await preview(hana, "update-12-3.csv");
  expect(update).toEqual({ create: 3, update: 12, unchanged: 85, error: 0 });
  await apply(hana, update);
  expect(await imported()).toBe(103);
  expect(await count("SELECT count(*) FROM \"user\" WHERE email = 'hana@roster.import.test' AND name = 'Hana Tesfaye Updated'")).toBe(1);

  const staffBefore = await count("SELECT count(*) FROM staff");
  const auditBefore = await count("SELECT count(*) FROM audit_log");
  const errors = await preview(hana, "errors.csv");
  expect(errors.error).toBeGreaterThan(0);
  await expect(dialogOf(hana).getByRole("button", { name: "Back" }).locator("xpath=following-sibling::button")).toBeDisabled();
  expect(await count("SELECT count(*) FROM staff")).toBe(staffBefore);
  expect(await count("SELECT count(*) FROM audit_log")).toBe(auditBefore);
  expect(await duplicates()).toBe(0);
  await hana.context().close();
});

test("directory search, filters and pages match the data; invited and deactivated people only for HR", async ({ browser }) => {
  for (const persona of ["ana", "hana"] as const) {
    // Everyone sees active people; HR also sees invited ones (the import's new people).
    const listed = await count(`SELECT count(*) FROM staff WHERE status IN (${persona === "hana" ? "'active', 'invited'" : "'active'"})`);
    const page = await pageAs(browser, persona);
    await page.goto("/directory");
    await expect(page.getByText(`1–25 of ${listed}`)).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(26);
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page.getByText(`26–50 of ${listed}`)).toBeVisible();

    // By email, partial name and title.
    await page.goto("/directory?q=ben%40roster.test");
    await expect(page.getByText("1–1 of 1")).toBeVisible();
    await page.goto("/directory?q=Cart");
    await expect(page.getByRole("row", { name: /Ben Carter ben@roster\.test/ })).toBeVisible();
    await page.goto("/directory?q=new.person2%40roster.test");
    if (persona === "hana") {
      await expect(page.getByText("1–1 of 1")).toBeVisible();
      await page.goto(`/directory?q=${encodeURIComponent("Updated Title")}`);
      await expect(page.getByRole("row", { name: /^Hana Tesfaye Updated hana@roster\.import\.test/ })).toBeVisible();
    } else {
      await expect(page.getByText("No one matches 'new.person2@roster.test'")).toBeVisible();
    }

    await page.goto("/directory?q=Max%20Rivera");
    if (persona === "hana") {
      await page.goto("/directory?q=Max%20Rivera&status=all");
      await expect(page.getByRole("row", { name: /^Max Rivera max@roster\.test/ })).toContainText("Deactivated");
    } else {
      await expect(page.getByText("No one matches 'Max Rivera'")).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Status" })).toBeHidden();
    }
    await page.context().close();
  }
});
