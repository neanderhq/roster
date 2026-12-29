import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import type { IsoDate } from "../../../lib/dates/iso";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { applyCarryOver, carryOverYears, previewCarryOver } from "../../../features/balances/carry-over";
import { loadBalance } from "../../../features/balances/queries";
import { setEntitlement } from "../../../features/balances/service";
import { recordLeaveForEmployee, submitLeave } from "../../../features/leave/service";
import { updateSettings } from "../../../features/settings/service";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_carry_over");

const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const ben = viewerFor("ben", "employee", "Ben Carter");
const eli = viewerFor("eli", "employee", "Eli Cohen");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql = async (text: string, values: unknown[] = []) => (await state.database.client.query(text, values)).rows as Record<string, any>[];
const TODAY = "2027-12-20" as IsoDate;
const rowOf = async (who: typeof ana, from = 2027) => (await previewCarryOver(hana, { from })).rows.find((row) => row.staffId === who.userId)!;
const apply = async () => applyCarryOver(hana, { from: 2027, stamp: (await previewCarryOver(hana, { from: 2027 })).stamp });
const next = async (who: typeof ana) => (await loadBalance(who.userId, 2028, TODAY))!;

async function setLimit(carryOverLimit: number) {
  const [row] = await sql("SELECT version, company_name, timezone, default_annual_allowance, fallback_approver_id FROM company_settings");
  await updateSettings(hana, { version: row!.version, companyName: row!.company_name, timezone: row!.timezone, defaultAnnualAllowance: row!.default_annual_allowance, fallbackApproverId: row!.fallback_approver_id ?? hana.userId, carryOverLimit });
}

beforeAll(async () => {
  setEmailSender(new FakeSender());
  await sql("UPDATE leave_entitlements SET opening_balance = 0");
  await sql("DELETE FROM leave_entitlements WHERE year = 2028");
});
beforeEach(() => setTestClock({ now: () => new Date("2027-12-20T09:00:00.000Z") }));
afterAll(() => {
  setEmailSender(null);
  setTestClock(null);
});

describe("carrying days over", () => {
  it("offers this year and last year, but none before the first with data", async () => {
    expect(await carryOverYears(2027)).toEqual([2026, 2027]);
    expect(await carryOverYears(2026)).toEqual([2026]);
    await expect(previewCarryOver(hana, { from: 2025 })).rejects.toMatchObject({ code: "INVALID" });
    await expect(previewCarryOver(mia, { from: 2027 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows what happens without changing anything", async () => {
    const before = await sql("SELECT * FROM leave_entitlements ORDER BY staff_id, year");
    const plan = await previewCarryOver(hana, { from: 2027 });
    expect(plan).toMatchObject({ from: 2027, to: 2028, limit: 5, running: true });
    const left = (await loadBalance(ana.userId, 2027, TODAY))!.available;
    expect(await rowOf(ana)).toMatchObject({ left, days: 5, lost: left - 5, outcome: "change" });
    expect(await sql("SELECT * FROM leave_entitlements ORDER BY staff_id, year")).toEqual(before);
  });

  it("carries everyone over in one step, and again without counting twice", async () => {
    const { rows } = await previewCarryOver(hana, { from: 2027 });
    expect(await apply()).toEqual({ people: rows.filter((row) => row.outcome === "change").length });
    expect(await next(ana)).toMatchObject({ opening: 5, carriedOver: 5, available: 25 });
    expect(await apply()).toEqual({ people: 0 });
    expect((await next(ana)).opening).toBe(5);
    expect(await sql("SELECT 1 FROM audit_log WHERE action = 'balance.carried_over' AND entity_id = $1", [`${ana.userId}:2028`])).toHaveLength(1);
  });

  it("refuses numbers that changed since the preview, and corrects only the difference", async () => {
    const { stamp } = await previewCarryOver(hana, { from: 2027 });
    const left = (await loadBalance(eli.userId, 2027, TODAY))!.available;
    await setEntitlement(hana, { staffId: eli.userId, year: 2027, version: (await loadBalance(eli.userId, 2027, TODAY))!.version ?? 1, annualAllowance: 20 - (left - 2.5), openingBalance: 0 });
    await expect(applyCarryOver(hana, { from: 2027, stamp })).rejects.toMatchObject({ code: "STALE" });
    expect(await rowOf(eli)).toMatchObject({ left: 2.5, days: 2.5, before: 5, outcome: "change" });
    expect(await apply()).toEqual({ people: 1 });
    expect(await next(eli)).toMatchObject({ opening: 2.5, carriedOver: 2.5 });
  });

  it("keeps an opening balance that HR typed in", async () => {
    const current = await next(ben);
    await setEntitlement(hana, { staffId: ben.userId, year: 2028, version: current.version!, annualAllowance: current.allowance, openingBalance: 9 });
    expect(await rowOf(ben)).toMatchObject({ outcome: "hand" });
    await apply();
    expect(await next(ben)).toMatchObject({ opening: 9, carriedOver: 0 });
  });

  it("does not take back days that are already planned", async () => {
    // Only the five carried days are left in 2028, and all of them are booked.
    await sql("UPDATE leave_entitlements SET annual_allowance = 0 WHERE staff_id = $1 AND year = 2028", [ana.userId]);
    await submitLeave(ana, { startDate: "2028-05-08", endDate: "2028-05-12", idempotencyKey: randomUUID() });
    await setLimit(0);
    expect(await rowOf(ana)).toMatchObject({ outcome: "spent", before: 5 });
    await apply();
    expect((await next(ana)).opening).toBe(5);
    expect((await next(eli)).opening).toBe(0);
    await setLimit(5);
  });

  it("does not count sick leave as days that were used", async () => {
    const { left } = await rowOf(ben);
    await recordLeaveForEmployee(hana, { employeeId: ben.userId, startDate: "2027-12-21", endDate: "2027-12-22", kind: "sick" });
    expect((await rowOf(ben)).left).toBe(left);
  });
});
