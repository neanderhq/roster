import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { balance, callAction, count, db, id, one, pageAs, pickDates, serverActions, signInPage } from "./helpers";

test.describe.configure({ mode: "serial" });

const actions = () => serverActions();
const submitInput = (startDate: string, endDate: string) => ({ startDate, endDate, note: null, idempotencyKey: randomUUID() });

test("the five personas match their balance table", async () => {
  const expected = { ana: [18, 0, 4], ben: [11, 5, 3], chen: [17, 3, 0], dana: [20, 0, 0], eli: [16, 0, 4] } as const;
  for (const [key, [available, pending, used]] of Object.entries(expected)) expect(await balance(key), key).toEqual({ available, pending, used });
});

test("calculation cases: each refused with its own code and nothing written, or counted correctly", async ({ browser }) => {
  const dana = await pageAs(browser, "dana");
  const ben = await pageAs(browser, "ben");
  const submit = actions().get("submitLeaveAction")!;
  const preview = actions().get("previewLeaveAction")!;
  const rows = () => count("SELECT count(*) FROM leave_requests WHERE employee_id IN ($1, $2)", [id("dana"), id("ben")]);
  const before = await rows();

  const cases: Array<[string, Page, string, string, string]> = [
    ["Sat 1 – Sun 2 May 2027", dana, "2027-05-01", "2027-05-02", "NO_WORKING_DAYS"],
    ["Fri 30 Apr 2027 (holiday)", dana, "2027-04-30", "2027-04-30", "NO_WORKING_DAYS"],
    ["reversed dates", dana, "2027-03-10", "2027-03-08", "INVALID_DATES"],
    ["a past start date", dana, "2027-01-15", "2027-01-15", "PAST_DATE"],
    ["an overlap with Ben's pending June leave", ben, "2027-06-09", "2027-06-10", "OVERLAP"],
    ["21 working days with 20 available", dana, "2027-03-08", "2027-04-05", "INSUFFICIENT_BALANCE"],
  ];
  for (const [label, page, start, end, code] of cases) {
    const result = await callAction(page.request, submit, submitInput(start, end));
    expect(result.ok, label).toBe(false);
    expect(result.code, label).toBe(code);
  }
  // Wed 30 Dec 2026 – Mon 4 Jan 2027 is in the past for everyone on 2027-02-01, so it is
  // checked where past dates are allowed: HR recording leave for Dana.
  const hana = await pageAs(browser, "hana");
  const crossing = await callAction(hana.request, actions().get("recordLeaveAction")!, { employeeId: id("dana"), startDate: "2026-12-30", endDate: "2027-01-04", note: null });
  expect(crossing.code).toBe("CROSSES_YEAR");
  await hana.context().close();
  expect(await rows()).toBe(before);

  // Mon 27 Sep – Fri 1 Oct 2027 counts 4 (27 Sep is a holiday), in the preview and the form.
  const counted = await callAction(dana.request, preview, { startDate: "2027-09-27", endDate: "2027-10-01" });
  expect(counted.body).toContain('"days":4');
  await dana.goto("/leave/new");
  await pickDates(dana, "2027-09-27", "2027-10-01");
  await expect(dana.getByText(/4 working days/)).toBeVisible();
  await pickDates(dana, "2027-05-01", "2027-05-02");
  await expect(dana.getByText("No working days in this range")).toBeVisible();
  await expect(dana.getByRole("button", { name: "Submit request" })).toBeDisabled();
  expect(await rows()).toBe(before);
  await dana.context().close();
  await ben.context().close();
});

/** A generated employee whose manager is active and who has no leave in Nov–Dec 2027. */
async function pickPair() {
  return one<{ employee: string; email: string; name: string; manager_email: string }>(`
    SELECT e.user_id AS employee, eu.email, eu.name, mu.email AS manager_email
    FROM staff e JOIN "user" eu ON eu.id = e.user_id
    JOIN staff m ON m.user_id = e.manager_id JOIN "user" mu ON mu.id = m.user_id
    JOIN v_balance_summary b ON b.staff_id = e.user_id AND b.year = 2027
    WHERE e.user_id LIKE 'seed-u%' AND e.status = 'active' AND m.status = 'active' AND mu.role = 'manager'
      AND m.user_id NOT IN ('seed-mia', 'seed-oscar', 'seed-chen') AND b.available >= 10
      AND NOT EXISTS (SELECT 1 FROM leave_requests r WHERE r.employee_id = e.user_id AND r.end_date >= '2027-11-01')
    ORDER BY e.user_id LIMIT 1`);
}

async function submitThroughForm(page: Page, start: string, end: string): Promise<string> {
  await page.goto("/leave/new");
  await pickDates(page, start, end);
  await expect(page.getByText(/Balance after this request/)).toBeVisible();
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page).toHaveURL(/\/leave\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

const history = async (requestId: string) =>
  (await db().query<{ t: string }>("SELECT coalesce(from_status::text, '-') || '>' || to_status AS t FROM leave_request_events WHERE request_id = $1 ORDER BY created_at, revision", [requestId])).rows.map((row) => row.t);
const statusOf = async (requestId: string) => one<{ status: string; revision: number }>("SELECT status, revision FROM leave_requests WHERE id = $1", [requestId]);

async function decide(browser: Browser, managerEmail: string, employeeName: string, day: string, decision: "Approve" | "Reject") {
  const manager = await signInPage(browser, managerEmail);
  await manager.goto("/approvals");
  const card = manager.getByRole("article", { name: `Leave request from ${employeeName}` }).filter({ hasText: day }).filter({ hasText: /Nov|Dec/ });
  if (decision === "Approve") {
    await card.getByRole("button", { name: /^Approve/ }).click();
    await expect(manager.getByText(`Approved ${employeeName}'s leave`)).toBeVisible();
  } else {
    await card.getByRole("button", { name: /^Reject/ }).click();
    await manager.getByLabel("Reason").fill("Team offsite that week");
    await manager.getByRole("button", { name: "Reject request" }).click();
    await expect(manager.getByText(`Rejected ${employeeName}'s leave`)).toBeVisible();
  }
  await manager.context().close();
}

test("submit → approve, submit → reject, withdraw, cancel before start, HR cancel after start, edit approved", async ({ browser }) => {
  const pair = await pickPair();
  const key = pair.employee.replace(/^seed-/, "");
  const start = await balance(key);
  const employee = await signInPage(browser, pair.email);

  // Submit → approve: 2 days used.
  const approved = await submitThroughForm(employee, "2027-11-08", "2027-11-09");
  expect(await balance(key)).toEqual({ ...start, available: start.available - 2, pending: start.pending + 2 });
  await decide(browser, pair.manager_email, pair.name, "8", "Approve");
  expect(await statusOf(approved)).toEqual({ status: "approved", revision: 1 });
  expect(await history(approved)).toEqual(["->pending", "pending>approved"]);
  expect(await balance(key)).toEqual({ ...start, available: start.available - 2, used: start.used + 2 });

  // Submit → reject: nothing used.
  const rejected = await submitThroughForm(employee, "2027-11-15", "2027-11-16");
  await decide(browser, pair.manager_email, pair.name, "15", "Reject");
  expect(await statusOf(rejected)).toEqual({ status: "rejected", revision: 1 });
  expect(await history(rejected)).toEqual(["->pending", "pending>rejected"]);

  // Withdraw a pending request.
  const withdrawn = await submitThroughForm(employee, "2027-11-22", "2027-11-23");
  await employee.getByRole("button", { name: "Withdraw" }).click();
  await employee.getByRole("button", { name: "Withdraw request" }).click();
  await expect(employee.getByText("Withdrawn", { exact: true }).first()).toBeVisible();
  expect(await history(withdrawn)).toEqual(["->pending", "pending>withdrawn"]);
  expect(await balance(key)).toEqual({ ...start, available: start.available - 2, used: start.used + 2 });

  // Cancel the approved one before it starts: back to the start.
  await employee.goto(`/leave/${approved}`);
  await employee.getByRole("button", { name: "Cancel leave" }).click();
  await employee.getByRole("alertdialog").getByRole("button", { name: "Cancel leave" }).click();
  await expect(employee.getByText("Leave cancelled").first()).toBeVisible();
  expect(await statusOf(approved)).toEqual({ status: "cancelled", revision: 1 });
  expect(await balance(key)).toEqual(start);

  // Edit an approved request: back to pending at revision 2.
  const edited = await submitThroughForm(employee, "2027-12-06", "2027-12-07");
  await decide(browser, pair.manager_email, pair.name, "6", "Approve");
  await employee.goto(`/leave/${edited}/edit`);
  await pickDates(employee, "2027-12-06", "2027-12-08");
  await expect(employee.getByText(/Balance after this request/)).toBeVisible();
  await employee.getByRole("button", { name: "Save changes" }).click();
  await expect(employee).toHaveURL(new RegExp(`/leave/${edited}$`));
  expect(await statusOf(edited)).toEqual({ status: "pending", revision: 2 });
  expect(await balance(key)).toEqual({ ...start, available: start.available - 3, pending: start.pending + 3 });
  await employee.context().close();

  // HR cancels leave that has already started, from the leave overview, with a reason; the days come back.
  const started = await one<{ id: string; employee_id: string; working_days: number; name: string; start_date: string }>(
    `SELECT r.id, r.employee_id, r.working_days, u.name, r.start_date::text AS start_date FROM leave_requests r
     JOIN staff s ON s.user_id = r.employee_id JOIN "user" u ON u.id = r.employee_id
     WHERE r.status = 'approved' AND r.start_date <= '2027-02-01' AND r.leave_year = 2027 AND s.status = 'active'
     ORDER BY r.start_date DESC LIMIT 1`,
  );
  const owner = started.employee_id.replace(/^seed-/, "");
  const ownerBefore = await balance(owner);
  const hana = await pageAs(browser, "hana");
  await hana.goto(`/admin/leave?person=${started.employee_id}&status=approved&from=${started.start_date}&to=${started.start_date}`);
  await hana.getByRole("button", { name: new RegExp(`^Actions for ${started.name}`) }).first().click();
  await hana.getByRole("menuitem", { name: "Cancel leave" }).click();
  await hana.getByLabel("Reason").fill("Recorded by mistake");
  await hana.getByRole("button", { name: "Cancel leave" }).click();
  await expect(hana.getByText(`Cancelled ${started.name}'s leave`)).toBeVisible();
  expect(await statusOf(started.id)).toMatchObject({ status: "cancelled" });
  expect(await balance(owner)).toEqual({ ...ownerBefore, available: ownerBefore.available + started.working_days, used: ownerBefore.used - started.working_days });
  await hana.context().close();
});

test("Mia cannot approve her own request; the only remaining HR admin cannot submit leave", async ({ browser }) => {
  const mia = await pageAs(browser, "mia");
  const submitted = await callAction(mia.request, actions().get("submitLeaveAction")!, submitInput("2027-10-11", "2027-10-12"));
  expect(submitted.ok).toBe(true);
  const own = await one<{ id: string; version: number }>("SELECT id, version FROM leave_requests WHERE employee_id = $1 AND start_date = '2027-10-11'", [id("mia")]);
  const approve = await callAction(mia.request, actions().get("approveAction")!, { requestId: own.id, version: own.version });
  expect(approve.code).toBe("NOT_FOUND");
  expect(await statusOf(own.id)).toEqual({ status: "pending", revision: 1 });
  await callAction(mia.request, actions().get("withdrawAction")!, { requestId: own.id, version: own.version }, `/leave/${own.id}`);
  await mia.context().close();

  // With Hugo deactivated, Hana is the only HR admin and has no manager: nobody could approve.
  await db().query("UPDATE staff SET status = 'deactivated' WHERE user_id = $1", [id("hugo")]);
  try {
    const hana = await pageAs(browser, "hana");
    const before = await count("SELECT count(*) FROM leave_requests WHERE employee_id = $1", [id("hana")]);
    const result = await callAction(hana.request, actions().get("submitLeaveAction")!, submitInput("2027-10-18", "2027-10-19"));
    expect(result.code).toBe("NO_APPROVER");
    expect(await count("SELECT count(*) FROM leave_requests WHERE employee_id = $1", [id("hana")])).toBe(before);
    await hana.context().close();
  } finally {
    await db().query("UPDATE staff SET status = 'active' WHERE user_id = $1", [id("hugo")]);
  }
});
