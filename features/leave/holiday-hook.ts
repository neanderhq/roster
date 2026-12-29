import "server-only";
import { and, asc, eq, gt, gte, inArray, lte, or, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { leaveRequests } from "@/lib/db/schema";
import { lockEntitlement, type Tx } from "@/lib/db/tx";
import type { IsoDate } from "@/lib/dates/iso";
import { countWorkingDays } from "@/lib/dates/working-days";
import { lockHolidays, type Executor } from "./approver";
import { auditShape, companyToday, insertEvent, loadHolidaysIn, nowIso } from "./core";
import { notifyRecalculated } from "./notify";

export const HOLIDAY_CHANGE_NOTE = "holiday change";
export const ALL_HOLIDAYS_NOTE = "All requested days are now holidays";

/** Requests a holiday change on these dates can recount: pending ones, and approved ones that have not started. */
const affectedBy = (dates: readonly IsoDate[], today: IsoDate) =>
  and(
    or(eq(leaveRequests.status, "pending"), and(eq(leaveRequests.status, "approved"), gt(leaveRequests.startDate, today))),
    or(...dates.map((date) => and(lte(leaveRequests.startDate, date), gte(leaveRequests.endDate, date)))),
  );

/** What adding holidays on these dates would do, without doing it. `withdrawn` requests are not among the `recounted`. */
export async function holidayImpact(executor: Executor, added: readonly IsoDate[]): Promise<{ recounted: number; withdrawn: number }> {
  if (added.length === 0) return { recounted: 0, withdrawn: 0 };
  const holidaySet = new Set([...(await loadHolidaysIn(executor)), ...added]);
  const rows = await executor
    .select({ start: leaveRequests.startDate, end: leaveRequests.endDate, days: leaveRequests.workingDays })
    .from(leaveRequests)
    .where(affectedBy(added, await companyToday(executor)));
  const days = rows.map((row) => ({ before: row.days, after: countWorkingDays(row.start as IsoDate, row.end as IsoDate, holidaySet).days }));
  return { recounted: days.filter((item) => item.after > 0 && item.after !== item.before).length, withdrawn: days.filter((item) => item.after === 0).length };
}

/**
 * Called inside the same transaction as every holiday change, with the dates affected.
 * Recounts the working days of pending requests, and of approved ones that have not
 * started, that cover those dates. A request left with no working days is withdrawn.
 * Started or finished leave is never touched.
 * Returns the outbox ids of the emails it queued; the caller drains them after commit.
 *
 * Lock order: the holiday lock, then entitlements in (employee, year) order, which is
 * the order every other writer uses, so two holiday changes cannot deadlock.
 */
export async function onHolidaysChanged(tx: Tx, dates: readonly IsoDate[], actorId: string | null = null): Promise<string[]> {
  if (dates.length === 0) return [];
  await lockHolidays(tx, "exclusive");
  const today = await companyToday(tx);
  const holidaySet = await loadHolidaysIn(tx);

  const affected = () =>
    tx
      .select()
      .from(leaveRequests)
      .where(affectedBy(dates, today))
      .orderBy(asc(leaveRequests.employeeId), asc(leaveRequests.leaveYear), asc(leaveRequests.startDate), asc(leaveRequests.id));

  const candidates = await affected();
  const seen = new Set<string>();
  for (const row of candidates) {
    const key = `${row.employeeId}:${row.leaveYear}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await lockEntitlement(tx, row.employeeId, row.leaveYear);
  }

  // Read again once the locks are held: a request may have been decided meanwhile.
  const outbox: string[] = [];
  for (const row of await affected()) {
    const days = countWorkingDays(row.startDate as IsoDate, row.endDate as IsoDate, holidaySet).days;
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
    await insertEvent(tx, { request: updated, from: row.status, to: updated.status, actorId, note: withdrawn ? ALL_HOLIDAYS_NOTE : HOLIDAY_CHANGE_NOTE });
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
