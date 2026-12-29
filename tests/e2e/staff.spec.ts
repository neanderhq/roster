import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { choose, settled } from "../support/fields";

test.skip(process.env.E2E_AUTH !== "1", "needs the auth container with a seeded database");

const PASSWORD = "Roster-Test-Password-1";
let attempt = 0;

async function signIn(page: Page, email: string) {
  attempt += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `203.15.${test.info().workerIndex % 250}.${attempt}` });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
}

test("HR edits Ana's title and manager, and the change shows in the list", async ({ page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/admin/staff?q=Ana%20Silva");
  await page.getByRole("link", { name: "Ana Silva" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ana Silva" })).toBeVisible();

  await page.getByLabel("Job title").fill("Lead Analyst");
  await choose(page, "Manager", "Chen Wei");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved")).toBeVisible();

  await page.goto("/admin/staff?q=Ana%20Silva");
  const row = page.getByRole("row", { name: /Ana Silva/ });
  await expect(row).toContainText("Lead Analyst");
  await expect(row).toContainText("Chen Wei");
});

test("employees and managers get the not-found page for staff admin", async ({ page }) => {
  await signIn(page, "mia@roster.test");
  await page.goto("/admin/staff");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto("/admin/departments");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("staff list and departments pass axe and fit at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const path of ["/admin/staff", "/admin/departments"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settled(page);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/staff");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("HR deactivates Omar while he is signed in elsewhere, and his next page load lands on sign-in", async ({ browser }) => {
  const omarContext = await browser.newContext();
  const omar = await omarContext.newPage();
  await signIn(omar, "omar@roster.test");

  const hrContext = await browser.newContext();
  const hr = await hrContext.newPage();
  await signIn(hr, "hana@roster.test");
  await hr.goto("/admin/staff?q=Omar");
  await hr.getByRole("link", { name: /^Omar/ }).click();
  await hr.getByRole("button", { name: "Deactivate", exact: true }).click();
  await hr.getByLabel("Reason").fill("Left the company");
  await hr.getByRole("button", { name: /^Deactivate Omar/ }).click();
  await expect(hr.getByText(/deactivated/i).first()).toBeVisible();

  await omar.goto("/");
  await expect(omar).toHaveURL(/\/sign-in/);

  await hr.getByRole("button", { name: "Reactivate" }).click();
  await hr.getByRole("button", { name: "Reactivate", exact: true }).last().click();
  await expect(hr.getByRole("button", { name: "Deactivate", exact: true })).toBeVisible();
  await omarContext.close();
  await hrContext.close();
});
