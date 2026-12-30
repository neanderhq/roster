import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { lockEntitlement, withTransaction } from "@/lib/db/tx";
import { leaveRequests, user } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { DomainError, type FieldErrors } from "@/lib/errors";
import { drainAfterCommit } from "@/lib/email/outbox";
import { validationError } from "@/lib/service-helpers";
import { decideContext, resolveApprover } from "@/features/leave/approver";
import {
  auditShape,
  companyToday,
  findRequest,
  insertEvent,
  nowIso,
  rethrowMapped,
  summarize,
  type LeaveRow,
  type LeaveStatus,
  type LeaveSummary,
} from "@/features/leave/core";
import { notifyApprovers, notifyCancelledByHr, notifyEmployee } from "@/features/leave/notify";
import type { Tx } from "@/lib/db/tx";
import { approveSchema, cancelSchema, rejectSchema, withdrawSchema } from "./schema";

type Spec = {
  requestId: string;
  version: number;
  /** The dates the caller saw. When they still hold, an older version number is no reason to refuse. */
  dates?: { start: string; end: string };
  from: LeaveStatus;
  to: LeaveStatus;
  auditAction: string;
  /** Whether the viewer may make this change. Runs with the request as the caller saw it: status `from`. */
  allowed: (request: LeaveRow, ctx: { approver: Awaited<ReturnType<typeof resolveApprover>>; today: IsoDate }) => boolean;
  /** Extra checks after authorization (field errors the caller can fix). */
  check?: (request: LeaveRow, ctx: { today: IsoDate }) => void;
  /** Columns written with the status change. */
  set?: Record<string, unknown>;
  /** Text for the history row. Never copied into an email. */
  eventNote?: string | null;
  /** The same actor repeating the change counts as a replay only when this holds. */
  sameActor?: (current: LeaveRow) => boolean;
  auditExtra?: Record<string, unknown>;
  /** Queues the emails for this change inside the transaction; returns the outbox ids. */
  notify?: (tx: Tx, row: LeaveRow) => Promise<string[]>;
};

/**
 * One status change, the same for all four decisions:
 * lock the person's balance, update the row only if it is still in the expected status and
 * version, write the history and audit rows. Repeating a change that already happened
 * returns `replay: true` and writes nothing; a different outcome is a CONFLICT.
 */
async function transition(viewer: Viewer, spec: Spec): Promise<LeaveSummary> {
  let outbox: string[] = [];
  try {
    const result = await withTransaction(async (tx) => {
      outbox = [];
      const first = await findRequest(tx, spec.requestId);
      if (!first) throw new DomainError("NOT_FOUND", "Not found");
      const today = await companyToday(tx);
      const approver = await resolveApprover(tx, first.employeeId);
      if (!spec.allowed({ ...first, status: spec.from }, { approver, today })) throw new DomainError("NOT_FOUND", "Not found");
      spec.check?.(first, { today });

      const version = spec.dates?.start === first.startDate && spec.dates.end === first.endDate ? first.version : spec.version;
      await lockEntitlement(tx, first.employeeId, first.leaveYear);
      const [row] = await tx
        .update(leaveRequests)
        .set({ ...spec.set, status: spec.to, version: sql`${leaveRequests.version} + 1`, updatedAt: nowIso() } as never)
        .where(and(eq(leaveRequests.id, spec.requestId), eq(leaveRequests.status, spec.from), eq(leaveRequests.version, version)))
        .returning();

      if (!row) {
        const current = (await findRequest(tx, spec.requestId))!;
        if (current.status === spec.to && (spec.sameActor?.(current) ?? true)) return summarize(current, true);
        if (current.status === spec.from) {
          throw new DomainError("STALE", "This request changed. Reload it and try again", undefined, { current: { status: current.status, version: current.version } });
        }
        const [actor] = current.decidedBy ? await tx.select({ name: user.name }).from(user).where(eq(user.id, current.decidedBy)).limit(1) : [];
        throw new DomainError("CONFLICT", `This request is already ${current.status}`, undefined, { status: current.status, by: actor?.name ?? null, at: current.updatedAt });
      }

      await insertEvent(tx, { request: row, from: spec.from, to: spec.to, actorId: viewer.userId, note: spec.eventNote });
      await writeAudit(tx, {
        actorId: viewer.userId,
        action: spec.auditAction,
        entityType: "leave_request",
        entityId: row.id,
        before: auditShape(first),
        after: { ...auditShape(row), ...spec.auditExtra },
      });
      outbox = (await spec.notify?.(tx, row)) ?? [];
      return summarize(row);
    });
    await drainAfterCommit(outbox);
    return result;
  } catch (error) {
    return rethrowMapped(error);
  }
}

export async function approveLeave(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  const parsed = approveSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  return transition(viewer, {
    requestId: parsed.data.requestId,
    version: parsed.data.version,
    from: "pending",
    to: "approved",
    auditAction: "leave.approved",
    allowed: (request, { approver }) => policies.decide.check(viewer, decideContext(request.employeeId, approver)),
    set: { decidedBy: viewer.userId, decidedAt: nowIso() },
    sameActor: (current) => current.decidedBy === viewer.userId,
    notify: (tx, row) => notifyEmployee(tx, "request_approved", row, viewer.name),
  });
}

export async function rejectLeave(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  const parsed = rejectSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { requestId, version, note } = parsed.data;
  return transition(viewer, {
    requestId,
    version,
    from: "pending",
    to: "rejected",
    auditAction: "leave.rejected",
    allowed: (request, { approver }) => policies.decide.check(viewer, decideContext(request.employeeId, approver)),
    set: { decidedBy: viewer.userId, decidedAt: nowIso(), decisionNote: note },
    eventNote: note,
    sameActor: (current) => current.decidedBy === viewer.userId,
    notify: (tx, row) => notifyEmployee(tx, "request_rejected", row, viewer.name),
  });
}

export async function withdrawLeave(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  const parsed = withdrawSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  return transition(viewer, {
    requestId: parsed.data.requestId,
    version: parsed.data.version,
    dates: parsed.data.dates,
    from: "pending",
    to: "withdrawn",
    auditAction: "leave.withdrawn",
    allowed: (request) => policies.withdraw.check(viewer, request),
    // Whoever was asked to decide hears that there is nothing left to decide.
    notify: (tx, row) => notifyApprovers(tx, "request_withdrawn", row, viewer.name),
  });
}

export async function cancelLeave(viewer: Viewer, rawInput: unknown): Promise<LeaveSummary> {
  const parsed = cancelSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const { requestId, version, reason } = parsed.data;
  return transition(viewer, {
    requestId,
    version,
    from: "approved",
    to: "cancelled",
    auditAction: "leave.cancelled",
    allowed: (request, { today }) => policies.cancel.check(viewer, { request, today }),
    check: (request, { today }) => {
      // The requester cancelling before the start needs no reason; anyone else (HR) must give one.
      const ownBeforeStart = request.employeeId === viewer.userId && request.startDate > today;
      if (!ownBeforeStart && !reason) {
        const fieldErrors: FieldErrors = { reason: ["Give a reason for cancelling this leave"] };
        throw new DomainError("INVALID", "Check the highlighted fields", fieldErrors);
      }
    },
    eventNote: reason,
    auditExtra: reason ? { reason } : undefined,
    // The requester cancelling tells whoever decides their leave; HR cancelling tells the employee and their manager.
    notify: (tx, row) => (row.employeeId === viewer.userId ? notifyApprovers(tx, "leave_cancelled", row, viewer.name) : notifyCancelledByHr(tx, row, viewer.name)),
  });
}
