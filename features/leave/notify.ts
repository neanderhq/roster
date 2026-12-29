import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { enqueueEmail } from "@/lib/email/outbox";
import { appLink } from "@/lib/email/links";
import { companySettings, staff, user } from "@/lib/db/schema";
import type { Tx } from "@/lib/db/tx";
import { resolveApprover } from "./approver";
import type { LeaveRow } from "./core";

export type Person = { userId: string; email: string; name: string };

type LeaveEmailKind =
  | "request_submitted"
  | "request_changed"
  | "request_approved"
  | "request_rejected"
  | "request_withdrawn"
  | "request_reminder"
  | "leave_cancelled"
  | "leave_cancelled_by_hr"
  | "leave_recorded"
  | "leave_auto_withdrawn";

async function activePeople(tx: Tx, ids: string[]): Promise<Person[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ userId: user.id, email: user.email, name: user.name })
    .from(user)
    .innerJoin(staff, eq(staff.userId, user.id))
    .where(and(inArray(user.id, ids), eq(staff.status, "active")));
  return rows;
}

export async function personById(tx: Tx, id: string): Promise<Person | null> {
  const [row] = await tx.select({ userId: user.id, email: user.email, name: user.name }).from(user).where(eq(user.id, id)).limit(1);
  return row ?? null;
}

/**
 * Who is asked to decide. A manager approver is that manager. For the HR fallback it is the
 * configured fallback approver when they are an active HR admin, otherwise every active HR
 * admin except the requester.
 */
export async function approverRecipients(tx: Tx, employeeId: string): Promise<Person[]> {
  const approver = await resolveApprover(tx, employeeId);
  if (!approver) return [];
  if (approver.kind === "manager") return activePeople(tx, [approver.userId]);

  const [settings] = await tx.select({ fallback: companySettings.fallbackApproverId }).from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (settings?.fallback && settings.fallback !== employeeId) {
    const [configured] = await tx
      .select({ userId: user.id, email: user.email, name: user.name })
      .from(user)
      .innerJoin(staff, eq(staff.userId, user.id))
      .where(and(eq(user.id, settings.fallback), eq(user.role, "hr_admin"), eq(staff.status, "active")))
      .limit(1);
    if (configured) return [configured];
  }
  return tx
    .select({ userId: user.id, email: user.email, name: user.name })
    .from(user)
    .innerJoin(staff, eq(staff.userId, user.id))
    .where(and(eq(user.role, "hr_admin"), eq(staff.status, "active"), ne(user.id, employeeId)));
}

/**
 * Queues one email per recipient inside the caller's transaction. Returns the new outbox ids.
 * No email says what kind of leave it is: that is for the person, their manager and HR to read after signing in.
 */
async function send(
  tx: Tx,
  kind: LeaveEmailKind,
  recipients: Person[],
  request: LeaveRow,
  names: { employeeName: string; actorName?: string },
  keyFor: (recipientId: string) => string,
): Promise<string[]> {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const person of recipients) {
    if (seen.has(person.userId)) continue;
    seen.add(person.userId);
    const id = await enqueueEmail(tx, {
      kind,
      to: person.email,
      idempotencyKey: keyFor(person.userId),
      payload: {
        employeeName: names.employeeName,
        actorName: names.actorName,
        startDate: request.startDate,
        endDate: request.endDate,
        startsAtNoon: request.startsAtNoon,
        endsAtNoon: request.endsAtNoon,
        days: request.workingDays ?? 0,
        link: appLink(`/leave/${request.id}`),
      },
    });
    if (id) ids.push(id);
  }
  return ids;
}

const transitionKey = (request: LeaveRow) => (recipientId: string) => `request:${request.id}:${request.revision}:${request.status}:${recipientId}`;

export async function notifyApprovers(tx: Tx, kind: "request_submitted" | "request_changed" | "request_withdrawn" | "leave_cancelled", request: LeaveRow, employeeName: string) {
  return send(tx, kind, await approverRecipients(tx, request.employeeId), request, { employeeName }, transitionKey(request));
}

export async function notifyEmployee(tx: Tx, kind: "request_approved" | "request_rejected" | "leave_recorded", request: LeaveRow, actorName: string) {
  const employee = await personById(tx, request.employeeId);
  if (!employee) return [];
  return send(tx, kind, [employee], request, { employeeName: employee.name, actorName }, transitionKey(request));
}

/** HR cancelled approved leave: tell the employee and their manager. */
export async function notifyCancelledByHr(tx: Tx, request: LeaveRow, actorName: string) {
  const employee = await personById(tx, request.employeeId);
  if (!employee) return [];
  const [row] = await tx.select({ managerId: staff.managerId }).from(staff).where(eq(staff.userId, request.employeeId)).limit(1);
  const manager = row?.managerId ? await activePeople(tx, [row.managerId]) : [];
  return send(tx, "leave_cancelled_by_hr", [employee, ...manager], request, { employeeName: employee.name, actorName }, transitionKey(request));
}

/** Deactivating someone closed their approved leave: tell their manager, unless the manager did it. */
export async function notifyLeaverClosed(tx: Tx, request: LeaveRow, actorId: string) {
  if (request.status !== "cancelled") return [];
  const employee = await personById(tx, request.employeeId);
  const [row] = await tx.select({ managerId: staff.managerId }).from(staff).where(eq(staff.userId, request.employeeId)).limit(1);
  if (!employee || !row?.managerId || row.managerId === actorId) return [];
  return send(tx, "leave_cancelled_by_hr", await activePeople(tx, [row.managerId]), request, { employeeName: employee.name }, transitionKey(request));
}

/** A request has waited too long. `number` counts the reminders for this version of it, from 0. */
export async function notifyReminder(tx: Tx, request: LeaveRow, employeeName: string, number: number) {
  return send(tx, "request_reminder", await approverRecipients(tx, request.employeeId), request, { employeeName }, (recipientId) => `reminder:${request.id}:${request.revision}:${number}:${recipientId}`);
}

/** A holiday change altered a request: the approver hears about new days, and everyone about a withdrawal. */
export async function notifyRecalculated(tx: Tx, request: LeaveRow, withdrawn: boolean) {
  const employee = await personById(tx, request.employeeId);
  if (!employee) return [];
  const key = (recipientId: string) => `recalc:${request.id}:${request.version}:${recipientId}`;
  const approvers = await approverRecipients(tx, request.employeeId);
  if (withdrawn) return send(tx, "leave_auto_withdrawn", [employee, ...approvers], request, { employeeName: employee.name }, key);
  return send(tx, "request_changed", approvers, request, { employeeName: employee.name }, key);
}
