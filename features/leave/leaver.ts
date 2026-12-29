import "server-only";
import { and, asc, eq, gt, gte, or, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { leaveRequests } from "@/lib/db/schema";
import { lockEntitlement, type Tx } from "@/lib/db/tx";
import type { IsoDate } from "@/lib/dates/iso";
import { db } from "@/lib/db/client";
import type { LeaveKind } from "@/lib/leave-kinds";
import type { Executor } from "./approver";
import { auditShape, companyToday, insertEvent, nowIso } from "./core";
import { notifyLeaverClosed } from "./notify";

export const LEAVER_NOTE = "Closed because the person was deactivated";

export type OpenLeaveRow = { id: string; kind: LeaveKind; startDate: IsoDate; endDate: IsoDate; startsAtNoon: boolean; endsAtNoon: boolean; workingDays: number; status: "pending" | "approved"; /** Approved and already begun: it stays as it is. */ started: boolean };

const openRequests = (executor: Executor, employeeId: string, today: IsoDate) =>
  executor
    .select()
    .from(leaveRequests)
    .where(and(eq(leaveRequests.employeeId, employeeId), or(eq(leaveRequests.status, "pending"), and(eq(leaveRequests.status, "approved"), gte(leaveRequests.endDate, today)))))
    .orderBy(asc(leaveRequests.leaveYear), asc(leaveRequests.startDate), asc(leaveRequests.id));

/** What deactivating someone would close, and leave that has begun. For HR, who already passed the policy check. */
export async function loadOpenLeave(employeeId: string): Promise<OpenLeaveRow[]> {
  const today = await companyToday(db());
  return (await openRequests(db(), employeeId, today)).map((row) => ({
    id: row.id,
    kind: row.kind,
    startDate: row.startDate as IsoDate,
    endDate: row.endDate as IsoDate,
    startsAtNoon: row.startsAtNoon,
    endsAtNoon: row.endsAtNoon,
    workingDays: row.workingDays ?? 0,
    status: row.status as "pending" | "approved",
    started: row.status === "approved" && row.startDate <= today,
  }));
}

/**
 * Closes a leaver's open leave in the transaction that deactivates them: waiting requests are
 * withdrawn and approved leave that has not begun is cancelled. The days return to the balance.
 * Leave that has begun is history and stays. Call `lockHolidays(tx, "exclusive")` before anything
 * else in the transaction, so no request can be sent or decided meanwhile.
 */
export async function closeLeaverLeave(tx: Tx, employeeId: string, actor: { userId: string; name: string }): Promise<{ closed: number; outbox: string[] }> {
  const today = await companyToday(tx);
  const rows = (await openRequests(tx, employeeId, today)).filter((row) => row.status === "pending" || row.startDate > today);
  for (const year of new Set(rows.map((row) => row.leaveYear))) await lockEntitlement(tx, employeeId, year);
  const outbox: string[] = [];
  let closed = 0;
  for (const row of rows) {
    const [updated] = await tx
      .update(leaveRequests)
      .set({ status: row.status === "pending" ? "withdrawn" : "cancelled", version: sql`${leaveRequests.version} + 1`, updatedAt: nowIso() })
      .where(and(eq(leaveRequests.id, row.id), eq(leaveRequests.version, row.version), or(eq(leaveRequests.status, "pending"), and(eq(leaveRequests.status, "approved"), gt(leaveRequests.startDate, today)))))
      .returning();
    if (!updated) continue;
    closed += 1;
    await insertEvent(tx, { request: updated, from: row.status, to: updated.status, actorId: actor.userId, note: LEAVER_NOTE });
    await writeAudit(tx, { actorId: actor.userId, action: "leave.closed_for_leaver", entityType: "leave_request", entityId: row.id, before: auditShape(row), after: auditShape(updated) });
    outbox.push(...(await notifyLeaverClosed(tx, updated, actor.userId)));
  }
  return { closed, outbox };
}
