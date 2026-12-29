import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { enqueueEmail, drainOutbox } from "../../../lib/email/outbox";
import { withTransaction } from "../../../lib/db/tx";
import { loadAuditOptions, listAudit, parseAuditFilter } from "../../../features/audit/queries";
import { addAdjustment } from "../../../features/balances/service";
import { emailCounts, listProblemEmails, loadAttention, maskEmail } from "../../../features/email-admin/queries";
import { retryAllFailed, retryEmail } from "../../../features/email-admin/service";
import { seedCompany, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_admin", { seed: false });

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const sender = new FakeSender();
const id = seedUserId;

beforeAll(async () => {
  setEmailSender(sender);
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
}, 300_000);
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});

/** An email that has failed once and is waiting for its next attempt. */
async function failedEmail(to: string, key: string): Promise<string> {
  sender.reset();
  sender.failNext(1);
  const rowId = await withTransaction((tx) => enqueueEmail(tx, { kind: "password_reset", to, payload: { name: "Test", link: "http://127.0.0.1:3000/reset" } as never, idempotencyKey: key }));
  await drainOutbox({ ids: [rowId!] });
  expect((await state.database.client.query("SELECT status FROM email_outbox WHERE id = $1", [rowId])).rows[0].status).toBe("failed");
  sender.reset();
  return rowId!;
}

describe("audit log", () => {
  it("lists seeded approvals and a balance change with who did it, newest first", async () => {
    await addAdjustment(hana, { staffId: id("ben"), year: 2027, deltaDays: 1, reason: "Audit test" });
    const { rows, total } = await listAudit(hana, {}, 1, "Africa/Addis_Ababa");
    expect(total).toBeGreaterThan(50);
    expect(rows).toHaveLength(50);
    const times = rows.map((row) => row.at);
    expect([...times].sort().reverse()).toEqual(times);

    const approval = await listAudit(hana, { action: "leave.approved", actorId: id("mia") }, 1, "Africa/Addis_Ababa");
    expect(approval.rows.length).toBeGreaterThan(0);
    expect(approval.rows.every((row) => row.actorName === "Mia Okafor" && row.entityType === "leave_request")).toBe(true);

    const [change] = (await listAudit(hana, { action: "balance.adjusted" }, 1, "Africa/Addis_Ababa")).rows;
    expect(change).toMatchObject({ actorName: "Hana Tesfaye", entityType: "balance_adjustment" });
    // Only what changed: the balance before, and the new values after.
    expect(Object.keys(change!.before ?? {})).toEqual(["available"]);
    expect(change!.after).toMatchObject({ deltaDays: 1, reason: "Audit test" });
  });

  it("filters by entity type and date range, and offers the existing values", async () => {
    const options = await loadAuditOptions(hana);
    expect(options.entityTypes).toContain("leave_request");
    expect(options.actions).toContain("leave.submitted");
    expect(options.actors.map((actor) => actor.name)).toContain("Mia Okafor");
    const none = await listAudit(hana, { entityType: "leave_request", from: "2030-01-01" as never }, 1, "UTC");
    expect(none.total).toBe(0);
    expect(parseAuditFilter((key) => ({ from: "not a date", action: "leave.approved" })[key as "from" | "action"])).toEqual({ action: "leave.approved" });
  });

  it("is for HR only", async () => {
    for (const viewer of [mia, ana]) {
      await expect(listAudit(viewer, {}, 1, "UTC")).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(loadAuditOptions(viewer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
});

describe("email delivery", () => {
  it("masks recipients", () => {
    expect(maskEmail("ana@roster.test")).toBe("a***@roster.test");
    expect(maskEmail("nonsense")).toBe("***");
  });

  it("lists failed emails with masked recipients and counts by status", async () => {
    const rowId = await failedEmail("ana@roster.test", "admin-test-list");
    const problems = await listProblemEmails(hana);
    const row = problems.find((item) => item.id === rowId)!;
    expect(row).toMatchObject({ recipient: "a***@roster.test", status: "failed", attempts: 1, retryable: true });
    expect(JSON.stringify(problems)).not.toContain("ana@roster.test");
    const counts = await emailCounts(hana);
    expect(counts.failed).toBeGreaterThanOrEqual(1);
    expect(counts.sent).toBeGreaterThan(0);
    await retryEmail(hana, rowId);
  });

  it("Retry now sends exactly once, even pressed twice", async () => {
    const rowId = await failedEmail("ben@roster.test", "admin-test-retry");
    // Retrying is allowed before the backoff has passed.
    expect(await retryEmail(hana, rowId)).toEqual({ queued: true });
    expect(sender.sentTo("ben@roster.test")).toHaveLength(1);
    await expect(retryEmail(hana, rowId)).rejects.toMatchObject({ code: "CONFLICT", message: "Already sent" });
    expect(sender.sentTo("ben@roster.test")).toHaveLength(1);
    const audit = await state.database.client.query("SELECT actor_id FROM audit_log WHERE action = 'email.retry' AND entity_id = $1", [rowId]);
    expect(audit.rows).toHaveLength(1);
  });

  it("resets a dead email's attempts, and refuses one whose payload is gone", async () => {
    const dead = await failedEmail("dana@roster.test", "admin-test-dead");
    await state.database.client.query("UPDATE email_outbox SET status = 'dead', attempts = 6 WHERE id = $1", [dead]);
    await retryEmail(hana, dead);
    expect(sender.sentTo("dana@roster.test")).toHaveLength(1);

    const expired = await failedEmail("eli@roster.test", "admin-test-expired");
    await state.database.client.query("UPDATE email_outbox SET payload = NULL WHERE id = $1", [expired]);
    await expect(retryEmail(hana, expired)).rejects.toMatchObject({ code: "INVALID", message: expect.stringContaining("too old to send again") });
    expect((await listProblemEmails(hana)).find((item) => item.id === expired)!.retryable).toBe(false);
    await state.database.client.query("DELETE FROM email_outbox WHERE id = $1", [expired]);
  });

  it("Retry all failed sends each one once", async () => {
    const a = await failedEmail("chen@roster.test", "admin-test-all-a");
    const b = await failedEmail("omar@roster.test", "admin-test-all-b");
    const result = await retryAllFailed(hana);
    expect(result.queued).toBeGreaterThanOrEqual(2);
    expect(sender.sentTo("chen@roster.test")).toHaveLength(1);
    expect(sender.sentTo("omar@roster.test")).toHaveLength(1);
    const rows = await state.database.client.query("SELECT status FROM email_outbox WHERE id = ANY($1)", [[a, b]]);
    expect(rows.rows.map((row) => row.status)).toEqual(["sent", "sent"]);
  });

  it("is for HR only", async () => {
    for (const viewer of [mia, ana]) {
      await expect(listProblemEmails(viewer)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(loadAttention(viewer, 2027)).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("counts what needs attention for the HR dashboard", async () => {
    await failedEmail("hugo@roster.test", "admin-test-attention");
    const attention = await loadAttention(hana, 2027);
    expect(attention.problemEmails).toBeGreaterThanOrEqual(1);
    const invited = await state.database.client.query("SELECT count(*) n FROM staff WHERE status = 'invited'");
    expect(attention.pendingInvites).toBe(Number(invited.rows[0].n));
    const negative = await state.database.client.query("SELECT count(*) n FROM v_balance_summary vb JOIN staff s ON s.user_id = vb.staff_id WHERE vb.year = 2027 AND vb.available < 0 AND s.status <> 'deactivated'");
    expect(attention.negativeBalances).toBe(Number(negative.rows[0].n));
  });
});
