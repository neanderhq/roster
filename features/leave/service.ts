import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { getPostgresCode } from "@/lib/db/pg-error";
import { personDefault } from "@/features/settings/queries";
import { lockEntitlement, withTransaction } from "@/lib/db/tx";
import { leaveRequests, staff } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { DomainError } from "@/lib/errors";
import { usesAllowance } from "@/lib/leave-kinds";
import { requireHr, validationError } from "@/lib/service-helpers";
import { drainAfterCommit } from "@/lib/email/outbox";
import { lockHolidays } from "./approver";
import { notifyApprovers, notifyEmployee } from "./notify";
import {
  auditShape,
  companyToday,
  findByKey,
  findRequest,
  fromAllowance,
  insertEvent,
  insufficient,
  loadHolidaysIn,
  nowIso,
  parseRange,
  priceRange,
  rethrowMapped,
  summarize,
  type LeaveSummary,
} from "./core";
import { editLeaveSchema, previewLeaveSchema, recordLeaveSchema, submitLeaveSchema } from "./schema";

/**
 * Submits leave for the signed-in person. Every check that can fail runs before any
 * write; the whole change (request, history row, audit row) commits or none of it does.
 * Sending the same `idempotencyKey` again returns the first request with `replay: true`.
 */
export async function submitLeave(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  const parsed = submitLeaveSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;
  let outbox: string[] = [];
  try {
    const result = await withTransaction(async (tx) => {
      outbox = [];
      const today = await companyToday(tx);
      const range = parseRange(input, today);
      await lockHolidays(tx, "shared");
      const locked = await lockEntitlement(tx, viewer.userId, range.year);
      const existing = await findByKey(tx, viewer.userId, input.idempotencyKey);
      if (existing) return summarize(existing, true);
      const priced = await priceRange(tx, viewer.userId, range, await loadHolidaysIn(tx));
      if (usesAllowance(input.kind) && priced.days > locked.available) throw insufficient(priced.days, locked.available);
      const [row] = await tx
        .insert(leaveRequests)
        .values({
          employeeId: viewer.userId,
          leaveYear: range.year,
          kind: input.kind,
          startDate: range.start,
          endDate: range.end,
          startsAtNoon: range.startsAtNoon,
          endsAtNoon: range.endsAtNoon,
          workingDays: priced.days,
          note: input.note,
          status: "pending",
          revision: 1,
          idempotencyKey: input.idempotencyKey,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
        .returning();
      await insertEvent(tx, { request: row!, from: null, to: "pending", actorId: viewer.userId });
      await writeAudit(tx, { actorId: viewer.userId, action: "leave.submitted", entityType: "leave_request", entityId: row!.id, after: auditShape(row!) });
      outbox = await notifyApprovers(tx, "request_submitted", row!, viewer.name);
      return summarize(row!);
    });
    await drainAfterCommit(outbox);
    return result;
  } catch (error) {
    if (getPostgresCode(error) === "23505") {
      const existing = await findByKey(db(), viewer.userId, input.idempotencyKey);
      if (existing) return summarize(existing, true);
    }
    return rethrowMapped(error);
  }
}

/**
 * Changes the dates or note of your own pending or approved leave. The request goes back
 * to pending at the next revision, so whoever decided has to decide again.
 */
export async function editLeave(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  const parsed = editLeaveSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;
  let outbox: string[] = [];
  try {
    const result = await withTransaction(async (tx) => {
      outbox = [];
      const first = await findRequest(tx, input.requestId);
      if (!first || first.employeeId !== viewer.userId) throw new DomainError("NOT_FOUND", "Not found");
      const today = await companyToday(tx);
      const kind = input.kind ?? first.kind;
      const range = parseRange({ ...input, startsAtNoon: input.startsAtNoon ?? first.startsAtNoon, endsAtNoon: input.endsAtNoon ?? first.endsAtNoon }, today);
      await lockHolidays(tx, "shared");
      const years = [...new Set([first.leaveYear, range.year])].sort((a, b) => a - b);
      const lockedByYear = new Map<number, Awaited<ReturnType<typeof lockEntitlement>>>();
      for (const year of years) lockedByYear.set(year, await lockEntitlement(tx, viewer.userId, year));

      // Read again under the lock: the request may have been decided while we waited.
      const current = (await findRequest(tx, input.requestId))!;
      if (current.status !== "pending" && current.status !== "approved") {
        throw new DomainError("CONFLICT", "This request can no longer be changed", undefined, { status: current.status });
      }
      if (current.version !== input.version) {
        throw new DomainError("STALE", "This request changed while you were editing", undefined, {
          current: { kind: current.kind, startDate: current.startDate, endDate: current.endDate, startsAtNoon: current.startsAtNoon, endsAtNoon: current.endsAtNoon, note: current.note, version: current.version, status: current.status },
        });
      }
      if (current.status === "approved" && current.startDate <= today) {
        throw new DomainError("PAST_DATE", "This leave has already started and can no longer be changed");
      }
      const priced = await priceRange(tx, viewer.userId, range, await loadHolidaysIn(tx));
      const locked = lockedByYear.get(range.year)!;
      // The request's own days are in `used` or `pending` already; give them back before checking.
      const available = locked.available + (current.leaveYear === range.year ? fromAllowance(current) : 0);
      if (usesAllowance(kind) && priced.days > available) throw insufficient(priced.days, available);

      const [row] = await tx
        .update(leaveRequests)
        .set({
          kind,
          startDate: range.start,
          endDate: range.end,
          startsAtNoon: range.startsAtNoon,
          endsAtNoon: range.endsAtNoon,
          leaveYear: range.year,
          workingDays: priced.days,
          note: input.note,
          status: "pending",
          revision: sql`${leaveRequests.revision} + 1`,
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          version: sql`${leaveRequests.version} + 1`,
          updatedAt: nowIso(),
        })
        .where(and(eq(leaveRequests.id, current.id), eq(leaveRequests.version, current.version), inArray(leaveRequests.status, ["pending", "approved"])))
        .returning();
      if (!row) throw new DomainError("CONFLICT", "This request can no longer be changed");
      await insertEvent(tx, { request: row, from: current.status, to: "pending", actorId: viewer.userId });
      await writeAudit(tx, {
        actorId: viewer.userId,
        action: "leave.edited",
        entityType: "leave_request",
        entityId: row.id,
        before: auditShape(current),
        after: auditShape(row),
      });
      outbox = await notifyApprovers(tx, "request_changed", row, viewer.name);
      return summarize(row);
    });
    await drainAfterCommit(outbox);
    return result;
  } catch (error) {
    return rethrowMapped(error);
  }
}

/** HR enters leave for someone else, already approved. Past dates are allowed. */
export async function recordLeaveForEmployee(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  requireHr(viewer);
  const parsed = recordLeaveSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;
  if (input.employeeId === viewer.userId) throw new DomainError("FORBIDDEN", "You cannot record leave for yourself. Submit it for approval instead");
  let outbox: string[] = [];
  try {
    const result = await withTransaction(async (tx) => {
      outbox = [];
      const [person] = await tx.select({ status: staff.status }).from(staff).where(eq(staff.userId, input.employeeId)).limit(1);
      if (!person || person.status !== "active") throw new DomainError("NOT_FOUND", "Not found");
      const today = await companyToday(tx);
      const range = parseRange(input, today, { skipPast: true });
      await lockHolidays(tx, "shared");
      const locked = await lockEntitlement(tx, input.employeeId, range.year);
      const priced = await priceRange(tx, input.employeeId, range, await loadHolidaysIn(tx));
      if (usesAllowance(input.kind) && priced.days > locked.available) throw insufficient(priced.days, locked.available);
      const [row] = await tx
        .insert(leaveRequests)
        .values({
          employeeId: input.employeeId,
          leaveYear: range.year,
          kind: input.kind,
          startDate: range.start,
          endDate: range.end,
          startsAtNoon: range.startsAtNoon,
          endsAtNoon: range.endsAtNoon,
          workingDays: priced.days,
          note: input.note,
          status: "approved",
          revision: 1,
          recordedBy: viewer.userId,
          decidedBy: viewer.userId,
          decidedAt: nowIso(),
          idempotencyKey: randomUUID(),
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
        .returning();
      await insertEvent(tx, { request: row!, from: null, to: "approved", actorId: viewer.userId });
      await writeAudit(tx, { actorId: viewer.userId, action: "leave.recorded", entityType: "leave_request", entityId: row!.id, after: { ...auditShape(row!), employeeId: input.employeeId } });
      outbox = await notifyEmployee(tx, "leave_recorded", row!, viewer.name);
      return summarize(row!);
    });
    await drainAfterCommit(outbox);
    return result;
  } catch (error) {
    return rethrowMapped(error);
  }
}

export type LeavePreview =
  | { ok: true; days: number; excludedWeekends: number; excludedHolidays: IsoDate[]; availableBefore: number; /** The same as before for a kind that does not use the allowance. */ availableAfter: number; approver: string }
  | { ok: false; code: string; message: string; days?: number; availableAfter?: number };

/** What a request would cost, or the first thing wrong with it. Reads only; takes no locks. */
export async function previewLeave(viewer: Viewer, rawInput: unknown): Promise<LeavePreview> {
  const parsed = previewLeaveSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;
  try {
    const today = await companyToday(db());
    const range = parseRange(input, today);
    const priced = await priceRange(db(), viewer.userId, range, await loadHolidaysIn(db()));

    let addBack = 0;
    if (input.requestId) {
      const current = await findRequest(db(), input.requestId);
      if (!current || current.employeeId !== viewer.userId) throw new DomainError("NOT_FOUND", "Not found");
      if (current.leaveYear === range.year && (current.status === "pending" || current.status === "approved")) addBack = fromAllowance(current);
    }
    const overlapping = await db()
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.employeeId, viewer.userId),
          inArray(leaveRequests.status, ["pending", "approved"]),
          sql`leave_span(${leaveRequests.startDate}, ${leaveRequests.endDate}, ${leaveRequests.startsAtNoon}, ${leaveRequests.endsAtNoon}) && leave_span(${range.start}::date, ${range.end}::date, ${range.startsAtNoon}::boolean, ${range.endsAtNoon}::boolean)`,
          input.requestId ? ne(leaveRequests.id, input.requestId) : undefined,
        ),
      )
      .limit(1);
    if (overlapping.length > 0) throw new DomainError("OVERLAP", "You already have leave on these dates");

    const availableBefore = (await peekAvailable(viewer.userId, range.year)) + addBack;
    const availableAfter = availableBefore - (usesAllowance(input.kind) ? priced.days : 0);
    if (usesAllowance(input.kind) && availableAfter < 0) return { ok: false, code: "INSUFFICIENT_BALANCE", message: insufficient(priced.days, availableBefore).message, days: priced.days, availableAfter };
    const approver = priced.approver.kind === "manager" ? "your manager" : "HR";
    return { ok: true, days: priced.days, excludedWeekends: priced.excludedWeekends, excludedHolidays: priced.excludedHolidays, availableBefore, availableAfter, approver };
  } catch (error) {
    if (error instanceof DomainError) return { ok: false, code: error.code, message: error.message };
    return rethrowMapped(error);
  }
}

/** Available days now, without creating anything: the default allowance stands in for a missing entitlement. */
async function peekAvailable(staffId: string, year: number): Promise<number> {
  const row = (await db().execute(sql`SELECT available FROM v_balance_summary WHERE staff_id = ${staffId} AND year = ${year}`)).rows[0] as { available: number } | undefined;
  if (row) return Number(row.available);
  return personDefault(staffId, year);
}
