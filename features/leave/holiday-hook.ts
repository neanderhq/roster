import "server-only";
import { and, asc, eq, gt, gte, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { leaveRequests, staff } from "@/lib/db/schema";
import { lockEntitlement, type Tx } from "@/lib/db/tx";
import type { IsoDate } from "@/lib/dates/iso";
import { countWorkingDays } from "@/lib/dates/working-days";
import { lockHolidays, type Executor } from "./approver";
import { auditShape, companyToday, insertEvent, loadHolidaysIn, nowIso, type LeaveRow } from "./core";
import { notifyRecalculated } from "./notify";

export const HOLIDAY_CHANGE_NOTE = "holiday change";
export const ALL_HOLIDAYS_NOTE = "All requested days are now holidays";
export const WORKING_DAYS_NOTE = "working days change";
export const NO_WORKING_DAYS_NOTE = "All requested days are now days off";

/** What a recount may touch: pending requests, and approved ones that have not started. */
const open = (today: IsoDate) => or(eq(leaveRequests.status, "pending"), and(eq(leaveRequests.status, "approved"), gt(leaveRequests.startDate, today)));
const covering = (dates: readonly IsoDate[]) => or(...dates.map((date) => and(lte(leaveRequests.startDate, date), gte(leaveRequests.endDate, date))));

type Counted = Pick<LeaveRow, "startDate" | "endDate" | "startsAtNoon" | "endsAtNoon"> & { weekdays: string };
const daysOf = (row: Counted, holidaySet: ReadonlySet<IsoDate>) => countWorkingDays(row.startDate as IsoDate, row.endDate as IsoDate, holidaySet, row).days;

/** What adding holidays on these dates would do, without doing it. `withdrawn` requests are not among the `recounted`. */
export async function holidayImpact(executor: Executor, added: readonly IsoDate[]): Promise<{ recounted: number; withdrawn: number }> {
  if (added.length === 0) return { recounted: 0, withdrawn: 0 };
  const holidaySet = new Set([...(await loadHolidaysIn(executor)), ...added]);
  const rows = await executor
    .select({ request: leaveRequests, weekdays: staff.workingWeekdays })
    .from(leaveRequests)
    .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
    .where(and(open(await companyToday(executor)), covering(added)));
  const days = rows.map(({ request, weekdays }) => ({ before: request.workingDays, after: daysOf({ ...request, weekdays }, holidaySet) }));
  return { recounted: days.filter((item) => item.after > 0 && item.after !== item.before).length, withdrawn: days.filter((item) => item.after === 0).length };
}

/** Called inside the same transaction as every holiday change, with the dates affected. */
export async function onHolidaysChanged(tx: Tx, dates: readonly IsoDate[], actorId: string | null = null): Promise<string[]> {
  if (dates.length === 0) return [];
  return recount(tx, covering(dates), actorId, { changed: HOLIDAY_CHANGE_NOTE, gone: ALL_HOLIDAYS_NOTE });
}

/** Called inside the same transaction as a change of someone's working days. */
export async function onWorkingDaysChanged(tx: Tx, employeeId: string, actorId: string | null): Promise<string[]> {
  return recount(tx, eq(leaveRequests.employeeId, employeeId), actorId, { changed: WORKING_DAYS_NOTE, gone: NO_WORKING_DAYS_NOTE });
}

/**
 * Recounts the working days of pending requests, and of approved ones that have not
 * started. A request left with no working days is withdrawn.
 * Started or finished leave is never touched.
 * Returns the outbox ids of the emails it queued; the caller drains them after commit.
 *
 * Lock order: the holiday lock, then entitlements in (employee, year) order, which is
 * the order every other writer uses, so two changes cannot deadlock.
 */
async function recount(tx: Tx, which: SQL | undefined, actorId: string | null, notes: { changed: string; gone: string }): Promise<string[]> {
  await lockHolidays(tx, "exclusive");
  const today = await companyToday(tx);
  const holidaySet = await loadHolidaysIn(tx);

  const affected = () =>
    tx
      .select({ request: leaveRequests, weekdays: staff.workingWeekdays })
      .from(leaveRequests)
      .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
      .where(and(open(today), which))
      .orderBy(asc(leaveRequests.employeeId), asc(leaveRequests.leaveYear), asc(leaveRequests.startDate), asc(leaveRequests.id));

  const candidates = await affected();
  const seen = new Set<string>();
  for (const { request: row } of candidates) {
    const key = `${row.employeeId}:${row.leaveYear}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await lockEntitlement(tx, row.employeeId, row.leaveYear);
  }

  // Read again once the locks are held: a request may have been decided meanwhile.
  const outbox: string[] = [];
  for (const { request: row, weekdays } of await affected()) {
    const days = daysOf({ ...row, weekdays }, holidaySet);
    if (days === row.workingDays) continue;
    const withdrawn = days === 0;
    const [updated] = await tx
      .update(leaveRequests)
      .set({
        // A request that is withdrawn keeps the days it asked for; only live requests are counted.
        workingDays: withdrawn ? row.workingDays : days,
        status: withdrawn ? "withdrawn" : row.status,
        version: sql`${leaveRequests.version} + 1`,
        updatedAt: nowIso(),
      })
      .where(and(eq(leaveRequests.id, row.id), eq(leaveRequests.version, row.version), inArray(leaveRequests.status, ["pending", "approved"])))
      .returning();
    if (!updated) continue;
    await insertEvent(tx, { request: updated, from: row.status, to: updated.status, actorId, note: withdrawn ? notes.gone : notes.changed });
    await writeAudit(tx, {
      actorId,
      action: "leave.recalculated",
      entityType: "leave_request",
      entityId: row.id,
      before: auditShape(row),
      after: auditShape(updated),
    });
    outbox.push(...(await notifyRecalculated(tx, updated, withdrawn)));
  }
  return outbox;
}
