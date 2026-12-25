import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../lib/clock";
import { DomainError } from "../../lib/errors";
import { applyBatch, cancelBatch, cleanupImports, createPreview } from "../../features/imports/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "./auth/helpers";

setupAuthDatabase("roster_imports");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const hugo = viewerFor("hugo", "hr_admin", "Hugo Brandt");
const NOW = new Date("2027-03-01T09:00:00.000Z");
const fixture = (name: string) => readFileSync(`tests/fixtures/imports/${name}`, "utf8");
const sql = (text: string, values: unknown[] = []) => state.database.client.query(text, values) as Promise<{ rows: Record<string, unknown>[] }>;
const count = async (table: string) => Number((await sql(`SELECT count(*) FROM ${table}`)).rows[0].count);

beforeEach(() => setTestClock({ now: () => NOW }));
afterAll(() => setTestClock(null));

const upload = (name: string, content = fixture(name)) =>
  createPreview(hana, { filename: name, content });

async function failure(promise: Promise<unknown>): Promise<DomainError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected a DomainError");
}

describe("clean import", () => {
  it("previews 100 creates, applies them and matches the counts", async () => {
    const preview = await upload("clean-100.csv", fixture("clean-100.csv"));
    expect(preview.counts).toEqual({ create: 100, update: 0, unchanged: 0, error: 0 });

    const before = await count("staff");
    const outcome = await applyBatch(hana, { batchId: preview.batchId, sendInvites: true });
    expect(outcome.counts).toEqual(preview.counts);
    expect(await count("staff")).toBe(before + 100);
    expect((await sql("SELECT count(*) FROM email_outbox WHERE kind = 'invitation'")).rows[0].count).toBe("100");
    expect((await sql("SELECT count(*) FROM invitations")).rows[0].count).toBe("100");
  });
});

describe("update import", () => {
  it("previews and applies 12 updates, 3 creates and 85 unchanged rows", async () => {
    const existing = (await sql("SELECT user_id FROM staff ORDER BY user_id")).rows as Array<{ user_id: string }>;
    const preview = await upload("update-12-3.csv");
    expect(preview.counts).toEqual({ create: 3, update: 12, unchanged: 85, error: 0 });

    const outcome = await applyBatch(hana, { batchId: preview.batchId, sendInvites: false });
    expect(outcome.counts).toEqual(preview.counts);
    const after = new Set(((await sql("SELECT user_id FROM staff")).rows as Array<{ user_id: string }>).map((row) => row.user_id));
    for (const row of existing) expect(after.has(row.user_id)).toBe(true);
    expect((await sql("SELECT count(*) FROM audit_log WHERE action = 'import.update'")).rows[0].count).toBe("12");
    expect((await sql("SELECT count(*) FROM audit_log WHERE action = 'import.applied'")).rows[0].count).toBe("2");
  });
});

describe("invalid imports", () => {
  it("marks each error on the right row and refuses to apply anything", async () => {
    const preview = await upload("errors.csv");
    expect(preview.counts.error).toBe(6);
    expect(preview.rows[0]?.action === "error" && preview.rows[0].errors).toContainEqual({
      field: "email",
      message: "Enter a valid email address",
    });
    expect(preview.rows[1]?.action === "error" && preview.rows[1].errors).toContainEqual({
      field: "manager_email",
      message: "This manager is not in Neander Employee Directory & Leave or the file",
    });
    for (const rowNumber of [2, 3]) {
      const row = preview.rows[rowNumber]!;
      expect(row.action === "error" && row.errors).toContainEqual({
        field: "email",
        message: "This email appears more than once in the file",
      });
    }
    for (const rowNumber of [4, 5]) {
      const row = preview.rows[rowNumber]!;
      expect(row.action === "error" && row.errors).toContainEqual({
        field: "manager_email",
        message: "This would create a management loop",
      });
    }

    const before = await Promise.all(["staff", "departments", "audit_log", "email_outbox"].map(count));
    const error = await failure(applyBatch(hana, { batchId: preview.batchId, sendInvites: true }));
    expect(error.code).toBe("INVALID");
    expect(error.message).toBe("Fix the errors before applying");
    expect(await Promise.all(["staff", "departments", "audit_log", "email_outbox"].map(count))).toEqual(before);
  });

  it("catches an import that removes the last HR admin", async () => {
    await sql(`UPDATE "user" SET role = 'manager' WHERE id <> $1`, [seedUserId("hana")]);
    await sql(`UPDATE company_settings SET fallback_approver_id = $1`, [seedUserId("hana")]);
    const content = `${fixture("clean-100.csv").split("\n")[0]}\nhana@roster.test,Hana Tesfaye,People Team Member,People,,employee,20,0\n`;
    const preview = await upload("last-hr-admin.csv", content);
    expect(preview.rows[0]?.action).toBe("error");
  });

  it("rejects a missing email column and accepts a semicolon file with a BOM", async () => {
    const missing = await failure(upload("missing-email-column.csv"));
    expect(missing.message).toBe("Missing column: email");

    const semicolon = await upload("semicolon-bom.csv");
    expect(semicolon.counts).toEqual({ create: 0, update: 1, unchanged: 1, error: 0 });
  });
});

describe("ownership and lifecycle", () => {
  it("refuses another HR user's batch and re-applying an applied batch", async () => {
    const preview = await upload("clean-100.csv");
    const notFound = await failure(applyBatch(hugo, { batchId: preview.batchId, sendInvites: false }));
    expect(notFound.code).toBe("NOT_FOUND");

    await applyBatch(hana, { batchId: preview.batchId, sendInvites: false });
    const again = await failure(applyBatch(hana, { batchId: preview.batchId, sendInvites: false }));
    expect(again.code).toBe("NOT_FOUND");
  });

  it("cancels a preview and deletes old imports after 30 days", async () => {
    await sql("DELETE FROM import_batches");
    const preview = await upload("clean-100.csv");
    await cancelBatch(hana, { batchId: preview.batchId });
    expect(await cleanupImports()).toEqual({ batches: 0 });

    setTestClock({ now: () => new Date(NOW.getTime() + 31 * 86_400_000) });
    expect(await cleanupImports()).toEqual({ batches: 1 });
    expect(await count("import_rows")).toBe(0);
  });
});

describe("job titles", () => {
  it("saves the job title of a new person", async () => {
    const header = fixture("clean-100.csv").split("\n")[0];
    const content = `${header}\ntitled.person@roster.import.test,Titled Person,Platform Engineer,People,,employee,20,0\n`;
    const preview = await upload("titled.csv", content);
    await applyBatch(hana, { batchId: preview.batchId, sendInvites: false });
    const saved = await sql("SELECT s.job_title FROM staff s JOIN \"user\" u ON u.id = s.user_id WHERE u.email = 'titled.person@roster.import.test'");
    expect(saved.rows[0].job_title).toBe("Platform Engineer");
  });
});
