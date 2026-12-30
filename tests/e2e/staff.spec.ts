import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { choose, pickDate, settled } from "../support/fields";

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
  await page.goto("/directory?q=Ana%20Silva");
  await page.getByRole("link", { name: "Ana Silva" }).click();
  const profile = page.getByRole("dialog", { name: "Ana Silva" });
  await profile.getByRole("button", { name: "Edit", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Edit person" });
  await drawer.getByLabel("Job title").fill("Lead Analyst");
  await choose(drawer, "Manager", "Chen Wei");
  await drawer.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(profile).toContainText("Lead Analyst");

  await page.goto("/directory?q=Ana%20Silva");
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

test("old addresses lead to the directory, and only HR sees what HR manages", async ({ browser, page }) => {
  await signIn(page, "hana@roster.test");
  await page.goto("/admin/staff");
  await expect(page).toHaveURL(/\/directory/);
  await expect(page.getByRole("columnheader", { name: "Role" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Invite person" })).toBeVisible();
  await page.goto("/admin/staff/seed-ben");
  await expect(page).toHaveURL(/\/directory\/seed-ben/);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();

  const context = await browser.newContext();
  const mia = await context.newPage();
  await signIn(mia, "mia@roster.test");
  await mia.goto("/directory?role=hr_admin&status=all&open=invite");
  await expect(mia.getByRole("heading", { level: 1, name: "Directory" })).toBeVisible();
  await expect(mia.getByRole("columnheader", { name: "Role" })).toHaveCount(0);
  await expect(mia.getByRole("button", { name: /Invite person|Import people/ })).toHaveCount(0);
  await expect(mia.getByRole("dialog")).toHaveCount(0);
  await mia.goto("/directory/seed-ben?open=edit");
  await expect(mia.getByRole("heading", { level: 1, name: "Ben Carter" })).toBeVisible();
  await expect(mia.getByRole("button", { name: /^(Edit|Deactivate)$/ })).toHaveCount(0);
  await expect(mia.getByRole("dialog")).toHaveCount(0);
  await context.close();
});

test("HR renames and deletes a department from its menu", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/admin/departments");
  await page.getByLabel("New department").fill("Field work");
  await page.getByRole("button", { name: "Add department" }).click();
  const list = page.getByRole("list", { name: "Departments", exact: true });
  await list.getByRole("button", { name: "Actions for Field work" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename department" });
  await dialog.getByLabel("Name").fill("Field service");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(list.getByRole("button", { name: "Actions for Field service" })).toBeFocused();
  await list.getByRole("button", { name: "Actions for Field service" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete department" }).click();
  await expect(list).not.toContainText("Field service");

  // An archived one leaves the choices for new people and can come back.
  await page.getByLabel("New department").fill("Old depot");
  await page.getByRole("button", { name: "Add department" }).click();
  await list.getByRole("button", { name: "Actions for Old depot" }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  const archived = page.getByRole("list", { name: "Archived departments" });
  await expect(archived).toContainText("Old depot");
  await expect(list).not.toContainText("Old depot");
  await settled(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await archived.getByRole("button", { name: "Actions for Old depot" }).click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect(list).toContainText("Old depot");

  // One with people in it offers the way to them, and nothing that cannot work.
  await list.getByRole("button", { name: "Actions for Engineering" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const question = page.getByRole("alertdialog", { name: "Engineering cannot be deleted yet" });
  await expect(question.getByRole("button")).toHaveText(["Close"]);
  await question.getByRole("link", { name: /^Show \d+ people$/ }).click();
  await expect(page).toHaveURL(/\/directory\?dept=.+&status=all/);
  await expect(page.getByRole("combobox", { name: "Department" })).toContainText("Engineering");
});

test("HR checks a file of people before anything is saved", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/directory");
  await page.getByRole("button", { name: "Import people" }).click();
  const dialog = page.getByRole("dialog", { name: "Import people" });
  const file = (rows: string) => dialog.getByLabel("CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(`email,full_name,job_title,role\n${rows}`) });
  await file("import.one@roster.test,Import One,Tester,employee\nnot-an-email,Broken Row,,employee\n");
  await expect(dialog.getByRole("status")).toContainText("1 new, 0 changed, 1 problem");
  await expect(dialog.getByRole("button", { name: /^Add/ })).toBeDisabled();
  await dialog.getByRole("button", { name: "Back" }).click();
  await file("import.one@roster.test,Import One,Tester,employee\n");
  await expect(dialog.getByRole("list", { name: "1 person without a manager" })).toContainText("Import One");
  await expect(dialog.getByText("1 person gets an email with a link to set a password.")).toBeVisible();
  await dialog.getByLabel("Send invitations to new people").click();
  await expect(dialog.getByText("Nobody gets an email.")).toBeVisible();
  await dialog.getByRole("button", { name: "Add 1 person" }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("Search directory").fill("Import One");
  await expect(page.getByRole("row", { name: /Import One/ })).toContainText("Invited");
});

test("staff list and departments pass axe and fit at 390 px", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  for (const path of ["/directory", "/directory/seed-ben", "/admin/departments"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settled(page);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target.join(" ")) }))).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/directory");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("HR invites a July joiner, cancels the invitation and removes the person", async ({ page }) => {
  await signIn(page, "hugo@roster.test");
  await page.goto("/directory");
  await page.getByRole("button", { name: "Invite person" }).click();
  const drawer = page.getByRole("dialog", { name: "Invite person" });
  await drawer.getByLabel("Name").fill("July Joiner");
  await drawer.getByLabel("Email").fill("july.joiner@roster.test");
  // A missing manager is visible, but does not stop saving.
  await expect(drawer.getByText("Without a manager, HR approves their leave")).toBeVisible();
  await choose(drawer, "Manager", "Mia Okafor");
  await expect(drawer.getByText("Without a manager, HR approves their leave")).toBeHidden();
  await choose(drawer, "Manager", "None");
  await pickDate(page, "Start date", "2027-07-05");
  await drawer.getByRole("button", { name: /^Send invitation|^Invite/ }).click();
  await expect(drawer).toBeHidden();
  await page.goto("/directory?q=July%20Joiner");
  await page.getByRole("link", { name: "July Joiner" }).click();
  await expect(page.getByText("5 Jul 2027")).toBeVisible();

  await page.getByRole("button", { name: "Cancel invitation" }).click();
  const question = page.getByRole("alertdialog", { name: "Cancel July Joiner's invitation?" });
  await expect(question.getByRole("button")).toHaveText([/^Keep invitation/, /^Cancel invitation/]);
  await question.getByRole("button", { name: "Cancel invitation" }).click();
  await expect(page.getByText("The invitation was cancelled.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "July Joiner" }).getByText("Invitation cancelled").first()).toBeVisible();
  await settled(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole("button", { name: "Remove person" }).click();
  await page.getByRole("button", { name: "Remove July Joiner" }).click();
  await expect(page).toHaveURL(/\/directory\?q=July/);
  await page.getByLabel("Search directory").fill("July Joiner");
  await expect(page.getByRole("link", { name: "July Joiner" })).toHaveCount(0);
});

test("HR deactivates Omar while he is signed in elsewhere, and his next page load lands on sign-in", async ({ browser }) => {
  const omarContext = await browser.newContext();
  const omar = await omarContext.newPage();
  await signIn(omar, "omar@roster.test");

  const hrContext = await browser.newContext();
  const hr = await hrContext.newPage();
  await signIn(hr, "hana@roster.test");
  await hr.goto("/directory?q=Omar");
  await hr.getByRole("link", { name: /^Omar/ }).click();
  await hr.getByRole("button", { name: "Deactivate", exact: true }).click();
  const dialog = hr.getByRole("dialog");
  await expect(dialog.getByText(/no open leave|closed$|already started/).first()).toBeVisible();
  await settled(hr);
  expect((await new AxeBuilder({ page: hr }).analyze()).violations).toEqual([]);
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
