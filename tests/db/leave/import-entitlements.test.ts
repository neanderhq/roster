import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { DomainError } from "../../../lib/errors";
import { applyBatch, createPreview } from "../../../features/imports/service";
import { seedUserId, setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_import_entitlements");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const HEADER = "email,full_name,job_title,department,manager_email,role,annual_allowance,opening_balance";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];

beforeEach(() => setTestClock({ now: () => new Date("2027-03-01T09:00:00.000Z") }));
afterAll(() => setTestClock(null));

const entitlement = async (key: string, year = 2027) =>
  (await sql("SELECT annual_allowance, opening_balance, version FROM leave_entitlements WHERE staff_id = $1 AND year = $2", [seedUserId(key), year]))[0];

describe("import applies allowances", () => {
  it("sets the current year's allowance and opening balance, and leaves blank cells alone", async () => {
    const file = [
      HEADER,
      "ben@roster.test,Ben Carter,,,mia@roster.test,employee,25,",
      "dana@roster.test,Dana Haile,,,mia@roster.test,employee,,3",
      "new.person@roster.test,New Person,,,,employee,18,2",
    ].join("\n");
    const preview = await createPreview(hana, { filename: "allowances.csv", content: file });
    expect(preview.counts.error).toBe(0);
    await applyBatch(hana, { batchId: preview.batchId, sendInvites: false });

    expect(await entitlement("ben")).toMatchObject({ annual_allowance: 25, opening_balance: 0 });
    expect(await entitlement("dana")).toMatchObject({ annual_allowance: 20, opening_balance: 3 });
    const [created] = await sql(
      `SELECT e.annual_allowance, e.opening_balance FROM leave_entitlements e JOIN "user" u ON u.id = e.staff_id
       WHERE u.email = 'new.person@roster.test' AND e.year = 2027`,
    );
    expect(created).toEqual({ annual_allowance: 18, opening_balance: 2 });
    expect(await entitlement("ben", 2026)).toMatchObject({ annual_allowance: 20 });
    const [{ n }] = await sql("SELECT count(*)::int AS n FROM audit_log WHERE action = 'balance.entitlement_changed'");
    expect(n).toBe(3);
  });

  it("refuses the whole import when an allowance would make a balance negative", async () => {
    const before = await sql("SELECT count(*)::int AS n FROM staff");
    const dana = await entitlement("dana");
    const file = [
      HEADER,
      "dana@roster.test,Dana Haile,,,mia@roster.test,employee,22,3",
      "ben@roster.test,Ben Carter,,,mia@roster.test,employee,0,0",
      "second.new@roster.test,Second New,,,,employee,20,0",
    ].join("\n");
    const preview = await createPreview(hana, { filename: "negative.csv", content: file });
    expect(preview.counts.error).toBe(0);
    const error = await applyBatch(hana, { batchId: preview.batchId, sendInvites: false }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("NEGATIVE_BALANCE");
    expect((error as DomainError).message).toContain("Ben Carter");
    expect(await sql("SELECT count(*)::int AS n FROM staff")).toEqual(before);
    expect(await entitlement("dana")).toEqual(dana);
    const [batch] = await sql("SELECT status FROM import_batches WHERE id = $1", [preview.batchId]);
    expect(batch.status).toBe("previewed");
  });
});
