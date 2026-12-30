import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test, type Browser } from "@playwright/test";
import { navFor } from "../../features/nav";
import { balance, BASE_URL, callAction, count, db, id, one, pageAs, PASSWORD, serverActions, type Persona } from "./helpers";

test.describe.configure({ mode: "serial" });

/** Every page under app/(app), as a URL pattern such as /leave/[requestId]/edit. */
function pageRegistry(): string[] {
  const root = join(process.cwd(), "app", "(app)");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      // Route groups such as (home) are not part of the URL.
      else if (entry === "page.tsx") found.push(`/${relative(root, dir).split("\\").join("/")}`.replace(/\/?\([^)]+\)/g, "").replace(/\/$/, "") || "/");
    }
  };
  walk(root);
  return found.sort();
}

/** Pages any signed-in person may open (their own data, or the open directory). */
const OPEN = new Set(["/", "/settings/profile", "/settings/password", "/settings/appearance", "/calendar", "/directory", "/directory/[personId]", "/leave", "/leave/new"]);
/** Addresses that only lead to the profile. */
const MOVED = ["/account", "/settings"];

let anaApproved: { id: string; version: number };
let benPending: { id: string; version: number };
const fill = (pattern: string) =>
  pattern.replace("[requestId]", anaApproved.id).replace("[userId]", id("ana")).replace("[personId]", id("ana"));

test.beforeAll(async () => {
  anaApproved = await one("SELECT id, version FROM leave_requests WHERE employee_id = $1 AND status = 'approved' AND start_date = '2027-03-01'", [id("ana")]);
  benPending = await one("SELECT id, version FROM leave_requests WHERE employee_id = $1 AND status = 'pending' ORDER BY start_date LIMIT 1", [id("ben")]);
});

test("Ana, Mia and Hana each see only their own navigation and data", async ({ browser }) => {
  for (const [persona, role, name] of [["ana", "employee", "Ana"], ["mia", "manager", "Mia"], ["hana", "hr_admin", "Hana"]] as const) {
    const page = await pageAs(browser, persona);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(`Hello, ${name}`);
    const expected = navFor(role).flatMap((section) => section.items.map((item) => item.label));
    const shown = await page.getByRole("navigation", { name: "Main" }).first().getByRole("link").allInnerTexts();
    expect(shown.map((label) => label.replace(/\s*\d+\s*$/, "").trim()), persona).toEqual(expected);
    await page.context().close();
  }

  // Ana's dashboard shows her own balance, which is the database's.
  const ana = await pageAs(browser, "ana");
  await ana.goto("/");
  const figures = await balance("ana");
  expect(figures).toEqual({ available: 18, pending: 0, used: 4 });
  await expect(ana.getByRole("button", { name: /^18 days left in 2027/ })).toBeVisible();
  await ana.goto("/leave?tab=approved");
  await expect(ana.getByRole("table")).toContainText("Mar");
  await expect(ana.locator("main")).not.toContainText("Ben Carter");
  await ana.context().close();

  // Mia's queue holds only her team's requests; Hana's overview holds the company.
  const mia = await pageAs(browser, "mia");
  await mia.goto("/approvals");
  await expect(mia.getByRole("article", { name: "Leave request from Ben Carter" }).first()).toBeVisible();
  await expect(mia.locator("main")).not.toContainText("Omar Farouk");
  await mia.context().close();
  const hana = await pageAs(browser, "hana");
  await hana.goto("/admin/leave?year=2027");
  await expect(hana.getByLabel("Totals for this filter")).toContainText(String(await count("SELECT count(*) FROM leave_requests WHERE leave_year = 2027")));
  await hana.context().close();
});

async function expectNoAccess(browser: Browser, persona: Persona) {
  const context = await browser.newContext({ storageState: `tests/acceptance/.auth/${persona}.json` });
  const allowed = new Set(OPEN);
  if (persona === "oscar") allowed.add("/approvals");
  const patterns = pageRegistry();
  expect(patterns.length).toBeGreaterThan(15);

  for (const address of MOVED) {
    const response = await context.request.get(address, { maxRedirects: 0 });
    expect(response.status(), `${persona} ${address}`).toBe(307);
    expect(new URL(response.headers().location!, BASE_URL).pathname).toBe("/settings/profile");
  }
  for (const pattern of patterns) {
    const response = await context.request.get(fill(pattern), { maxRedirects: 0 });
    const body = await response.text();
    if (allowed.has(pattern)) {
      expect(response.status(), `${persona} ${pattern}`).toBe(200);
      if (pattern === "/directory/[personId]") expect(body, "no leave panel on someone else's profile").not.toContain("Available");
      if (pattern === "/approvals") expect(body).not.toContain("Ana Silva");
    } else {
      expect(response.status(), `${persona} ${pattern}`).toBe(404);
      expect(body, `${persona} ${pattern}`).not.toContain("ana@roster.test");
      expect(body, `${persona} ${pattern}`).not.toContain("Ana Silva");
    }
  }

  for (const report of ["requests", "balances", "business"]) {
    expect((await context.request.get(`/api/exports/${report}`)).status(), `${persona} ${report}`).toBe(404);
  }
  const team = await context.request.get("/api/exports/team-requests");
  expect(team.status()).toBe(persona === "oscar" ? 200 : 404);
  if (team.ok()) expect(await team.text()).not.toContain("Ana Silva");
  const mine = await context.request.get("/api/exports/my-history");
  expect(mine.status()).toBe(200);
  expect(await mine.text()).not.toContain("Ana Silva");

  // Every Server Action that is not "about yourself", posted directly with inputs aimed at
  // other people's records, answers NOT_FOUND and changes nothing.
  const holiday = await one<{ id: string; date: string }>("SELECT id, date::text AS date FROM holidays ORDER BY date LIMIT 1");
  const department = await one<{ id: string }>("SELECT id FROM departments ORDER BY name LIMIT 1");
  const settings = await one<{ version: number }>("SELECT version FROM company_settings");
  const someUuid = "00000000-0000-4000-8000-000000000001";
  const inputs: Record<string, unknown> = {
    approveAction: { requestId: benPending.id, version: benPending.version },
    rejectAction: { requestId: benPending.id, version: benPending.version, note: "acceptance" },
    withdrawAction: { requestId: benPending.id, version: benPending.version },
    cancelAction: { requestId: anaApproved.id, version: anaApproved.version, reason: "acceptance" },
    editLeaveAction: { requestId: anaApproved.id, version: anaApproved.version, startDate: "2027-03-01", endDate: "2027-03-02", note: null },
    recordLeaveAction: { employeeId: id("ana"), startDate: "2027-09-06", endDate: "2027-09-07", note: null },
    addAdjustmentAction: { staffId: id("ana"), year: 2027, deltaDays: 5, reason: "acceptance" },
    setEntitlementAction: { staffId: id("ana"), year: 2027, version: 1, annualAllowance: 30, openingBalance: 0 },
    previewCarryOverAction: { from: 2027 },
    applyCarryOverAction: { from: 2027, stamp: "0".repeat(64) },
    removeInvitedAction: { userId: id("ana"), version: 1 },
    retryEmailAction: { id: someUuid },
    retryAllFailedAction: {},
    addHolidayAction: { date: "2027-12-24", name: "Acceptance" },
    updateHolidayAction: { id: holiday.id, version: 1, date: holiday.date, name: "Acceptance" },
    deleteHolidayAction: { id: holiday.id },
    previewHolidaysAction: { text: "2027-12-24 Acceptance" },
    addHolidaysBulkAction: { text: "2027-12-24 Acceptance", expected: { added: 1, renamed: 0 } },
    uploadImportAction: { filename: "people.csv", content: "email,full_name\nnew.person@roster.test,New Person\n" },
    applyImportAction: { batchId: someUuid, sendInvites: false },
    cancelImportAction: { batchId: someUuid },
    updateSettingsAction: { version: settings.version, companyName: "Acceptance", timezone: "UTC", defaultAnnualAllowance: 30, fallbackApproverId: id("hana") },
    saveLogoAction: { image: "iVBORw0KGgo=" },
    removeLogoAction: {},
    inviteStaffAction: { name: "Acceptance Person", email: "acceptance.person@roster.test", role: "employee" },
    updateStaffAction: { userId: id("ana"), version: 1, name: "Ana Silva", email: "ana@roster.test", jobTitle: "Owner", departmentId: null, managerId: null, role: "hr_admin" },
    resendInviteAction: { userId: id("ana") },
    revokeInviteAction: { userId: id("ana") },
    invitationLinkAction: { userId: id("ana") },
    passwordLinkAction: { userId: id("ana") },
    savePictureAction: { personId: id("ana"), image: "iVBORw0KGgo=" },
    removePictureAction: { personId: id("ana") },
    createDepartmentAction: { name: "Acceptance" },
    renameDepartmentAction: { id: department.id, version: 1, name: "Acceptance" },
    archiveDepartmentAction: { id: department.id, archived: true },
    deleteDepartmentAction: { id: department.id },
    deactivateStaffAction: { userId: id("ana"), version: 1, reason: "acceptance", reassign: [] },
    reactivateStaffAction: { userId: id("max"), version: 1 },
  };
  const actions = serverActions();
  const before = await one("SELECT (SELECT count(*) FROM leave_requests) r, (SELECT count(*) FROM holidays) h, (SELECT count(*) FROM staff) s, (SELECT count(*) FROM departments) d, (SELECT count(*) FROM balance_adjustments) a, (SELECT max(id) FROM audit_log) l");
  for (const [name, input] of Object.entries(inputs)) {
    const action = actions.get(name);
    expect(action, `${name} is in the build`).toBeTruthy();
    const page = action!.page.replace("[requestId]", benPending.id).replace(/\[(userId|personId)\]/, id("ana"));
    const result = await callAction(context.request, action!, input, page);
    expect(result.ok, `${persona} ${name}`).toBe(false);
    expect(result.code, `${persona} ${name}: ${result.body.slice(0, 200)}`).toBe("NOT_FOUND");
    expect(result.body).not.toContain("ana@roster.test");
  }
  // Only the actions every person may call are left out, and they are covered by gate C.
  const covered = new Set([...Object.keys(inputs), "submitLeaveAction", "previewLeaveAction", "passwordChangedAction", "acceptInviteAction"]);
  expect([...actions.keys()].filter((name) => !covered.has(name))).toEqual([]);
  expect(await one("SELECT (SELECT count(*) FROM leave_requests) r, (SELECT count(*) FROM holidays) h, (SELECT count(*) FROM staff) s, (SELECT count(*) FROM departments) d, (SELECT count(*) FROM balance_adjustments) a, (SELECT max(id) FROM audit_log) l")).toEqual(before);
  await context.close();
}

test("Omar (unrelated employee) gets 404 for every protected page, export and action", async ({ browser }) => {
  await expectNoAccess(browser, "omar");
});

test("Oscar (another team's manager) gets 404 for every protected page, export and action", async ({ browser }) => {
  await expectNoAccess(browser, "oscar");
});

test("the calendar payload never carries a note, for any role", async ({ browser }) => {
  const original = await one<{ note: string | null; decision_note: string | null }>("SELECT note, decision_note FROM leave_requests WHERE id = $1", [anaApproved.id]);
  await db().query("UPDATE leave_requests SET note = 'SECRET-NOTE-123', decision_note = 'SECRET-NOTE-123' WHERE id = $1", [anaApproved.id]);
  try {
    for (const persona of ["ana", "mia", "hana"] as const) {
      const page = await pageAs(browser, persona);
      const response = await page.request.get("/calendar?range=1w&from=2027-03-01");
      const body = await response.text();
      expect(response.status()).toBe(200);
      expect(body, persona).toContain("Ana Silva");
      for (const forbidden of ["SECRET-NOTE-123", '"note"', '\\"note\\"', "decision_note", "decisionNote"]) expect(body, `${persona}: ${forbidden}`).not.toContain(forbidden);
      await page.context().close();
    }
  } finally {
    await db().query("UPDATE leave_requests SET note = $2, decision_note = $3 WHERE id = $1", [anaApproved.id, original.note, original.decision_note]);
  }
});

test("Hana deactivates Omar while he is signed in: next request goes to sign-in, sign-in and reset are refused, history stays", async ({ browser }) => {
  const omar = await pageAs(browser, "omar");
  await omar.goto("/");
  await expect(omar.getByRole("heading", { level: 1 })).toContainText("Hello, Omar");
  const history = await count("SELECT count(*) FROM leave_requests WHERE employee_id = $1", [id("omar")]);

  const hana = await pageAs(browser, "hana");
  await hana.goto(`/directory/${id("omar")}`);
  await hana.getByRole("button", { name: "Deactivate", exact: true }).click();
  await hana.getByLabel("Reason").fill("Left the company");
  await hana.getByRole("button", { name: /^Deactivate Omar/ }).click();
  await expect(hana.getByRole("button", { name: "Reactivate" })).toBeVisible();

  await omar.goto("/");
  await expect(omar).toHaveURL(/\/sign-in/);
  expect(await one("SELECT status FROM staff WHERE user_id = $1", [id("omar")])).toEqual({ status: "deactivated" });
  expect(await count("SELECT count(*) FROM session WHERE user_id = $1", [id("omar")])).toBe(0);

  const origin = { origin: BASE_URL, "x-forwarded-for": "203.21.9.1" };
  const signIn = await omar.request.post("/api/auth/sign-in/email", { headers: origin, data: { email: "omar@roster.test", password: PASSWORD } });
  expect(signIn.ok()).toBe(false);
  const resets = () => count("SELECT count(*) FROM email_outbox WHERE to_email = 'omar@roster.test' AND kind = 'password_reset'");
  const resetsBefore = await resets();
  await omar.request.post("/api/auth/request-password-reset", { headers: origin, data: { email: "omar@roster.test", redirectTo: "/reset-password" } });
  expect(await resets()).toBe(resetsBefore);
  expect(await count("SELECT count(*) FROM invitations WHERE staff_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL", [id("omar")])).toBe(0);

  // History and reports keep him.
  expect(await count("SELECT count(*) FROM leave_requests WHERE employee_id = $1", [id("omar")])).toBe(history);
  expect(await count("SELECT count(*) FROM audit_log WHERE action = 'staff.deactivated' AND entity_id = $1", [id("omar")])).toBe(1);
  await hana.goto(`/admin/leave?person=${id("omar")}`);
  await expect(hana.getByLabel("Totals for this filter")).toContainText(String(history));
  await omar.context().close();
  await hana.context().close();
});
