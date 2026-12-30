import "server-only";
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { policies } from "@/lib/authz/policies";
import { relationTo } from "@/lib/authz/relationship";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { leaveRequests, staff, user } from "@/lib/db/schema";
import type { OwnLeave } from "@/components/app/leave-days";
import { addDays, type IsoDate } from "@/lib/dates/iso";
import { decideContext, resolveApprover } from "./approver";
import type { LeaveKind } from "@/lib/leave-kinds";
import type { LeaveStatus } from "./core";

export type LeaveTab = "all" | "pending" | "approved" | "past" | "closed";
export const LEAVE_TABS: Array<{ id: LeaveTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "past", label: "Past" },
  { id: "closed", label: "Closed" },
];
export const parseTab = (value: string | undefined): LeaveTab => (LEAVE_TABS.some((tab) => tab.id === value) ? (value as LeaveTab) : "all");

export type LeaveListRow = {
  id: string;
  kind: LeaveKind;
  startDate: IsoDate;
  endDate: IsoDate;
  startsAtNoon: boolean;
  endsAtNoon: boolean;
  workingDays: number;
  status: LeaveStatus;
  revision: number;
  updatedAt: string;
};

const columns = {
  id: leaveRequests.id,
  kind: leaveRequests.kind,
  startDate: leaveRequests.startDate,
  endDate: leaveRequests.endDate,
  startsAtNoon: leaveRequests.startsAtNoon,
  endsAtNoon: leaveRequests.endsAtNoon,
  workingDays: leaveRequests.workingDays,
  status: leaveRequests.status,
  revision: leaveRequests.revision,
  updatedAt: leaveRequests.updatedAt,
};

const toRow = (row: Omit<LeaveListRow, "startDate" | "endDate" | "workingDays"> & { startDate: string; endDate: string; workingDays: number | null }): LeaveListRow => ({
  ...row,
  startDate: row.startDate as IsoDate,
  endDate: row.endDate as IsoDate,
  workingDays: row.workingDays ?? 0,
});

/** The signed-in person's own requests for a leave year, newest dates first. */
export async function listMyLeave(employeeId: string, { tab, year, today }: { tab: LeaveTab; year: number; today: IsoDate }): Promise<LeaveListRow[]> {
  const filters: Record<LeaveTab, SQL | undefined> = {
    all: undefined,
    pending: eq(leaveRequests.status, "pending"),
    approved: and(eq(leaveRequests.status, "approved"), gte(leaveRequests.endDate, today)),
    past: and(eq(leaveRequests.status, "approved"), lt(leaveRequests.endDate, today)),
    closed: inArray(leaveRequests.status, ["rejected", "withdrawn", "cancelled"]),
  };
  const rows = await db()
    .select(columns)
    .from(leaveRequests)
    .where(and(eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.leaveYear, year), filters[tab]))
    .orderBy(desc(leaveRequests.startDate), desc(leaveRequests.id));
  return rows.map(toRow);
}

/** Years in which the person has requests, with how many of those are still ahead, newest first. */
export async function leaveYears(employeeId: string, today: IsoDate): Promise<Array<{ year: number; ahead: number }>> {
  const ahead = sql<number>`count(*) FILTER (WHERE ${leaveRequests.status} IN ('pending', 'approved') AND ${leaveRequests.endDate} >= ${today})`.mapWith(Number);
  return db().select({ year: leaveRequests.leaveYear, ahead }).from(leaveRequests).where(eq(leaveRequests.employeeId, employeeId)).groupBy(leaveRequests.leaveYear).orderBy(desc(leaveRequests.leaveYear));
}

/** The person's own open leave from today on, for the picture in the leave form. */
export async function openLeave(employeeId: string, today: IsoDate): Promise<OwnLeave[]> {
  const rows = await db()
    .select({ id: leaveRequests.id, start: leaveRequests.startDate, end: leaveRequests.endDate, startsAtNoon: leaveRequests.startsAtNoon, endsAtNoon: leaveRequests.endsAtNoon, status: leaveRequests.status })
    .from(leaveRequests)
    .where(and(eq(leaveRequests.employeeId, employeeId), inArray(leaveRequests.status, ["pending", "approved"]), gte(leaveRequests.endDate, addDays(today, -1))))
    .orderBy(asc(leaveRequests.startDate));
  return rows as OwnLeave[];
}

export type TimelineEvent = {
  id: string;
  revision: number;
  from: LeaveStatus | null;
  to: LeaveStatus;
  actorId: string | null;
  actorName: string | null;
  kind: LeaveKind;
  startDate: IsoDate;
  endDate: IsoDate;
  startsAtNoon: boolean;
  endsAtNoon: boolean;
  workingDays: number | null;
  note: string | null;
  at: string;
};

export type LeaveDetail = {
  id: string;
  employeeId: string;
  employeeName: string;
  /** The weekdays this person works. */
  weekdays: string;
  kind: LeaveKind;
  startDate: IsoDate;
  endDate: IsoDate;
  startsAtNoon: boolean;
  endsAtNoon: boolean;
  workingDays: number;
  status: LeaveStatus;
  revision: number;
  version: number;
  note: string | null;
  decisionNote: string | null;
  recordedBy: string | null;
  /** Who will decide it while pending: "Your manager" / "HR" from the employee's side. */
  approver: { kind: "manager" | "hr"; name: string | null } | null;
  /** Whether the viewer may approve or reject it now. */
  canDecide: boolean;
  events: TimelineEvent[];
};

/**
 * One request with its history, or null when it does not exist or the viewer may not see
 * this person's leave (the page answers 404 for both).
 */
export async function loadLeaveDetail(viewer: Viewer, requestId: string): Promise<LeaveDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return null;
  const [row] = await db()
    .select({ request: leaveRequests, employeeName: user.name, weekdays: staff.workingWeekdays })
    .from(leaveRequests)
    .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
    .innerJoin(user, eq(user.id, leaveRequests.employeeId))
    .where(eq(leaveRequests.id, requestId))
    .limit(1);
  if (!row) return null;
  const relation = await relationTo(viewer, row.request.employeeId);
  if (!policies.viewLeave.check(viewer, { relation })) return null;

  const events = await db().execute(sql`
    SELECT e.id, e.revision, e.from_status, e.to_status, e.actor_id, u.name AS actor_name,
           to_char(e.start_date, 'YYYY-MM-DD') AS start_date, to_char(e.end_date, 'YYYY-MM-DD') AS end_date,
           e.kind, e.starts_at_noon, e.ends_at_noon, e.working_days, e.note, e.created_at
    FROM leave_request_events e
    LEFT JOIN "user" u ON u.id = e.actor_id
    WHERE e.request_id = ${requestId}
    ORDER BY e.created_at ASC, e.revision ASC, e.id ASC
  `);

  let approver: LeaveDetail["approver"] = null;
  let canDecide = false;
  if (row.request.status === "pending") {
    const resolved = await resolveApprover(db(), row.request.employeeId);
    canDecide = policies.decide.check(viewer, decideContext(row.request.employeeId, resolved));
    if (resolved?.kind === "manager") {
      const [manager] = await db().select({ name: user.name }).from(user).where(eq(user.id, resolved.userId)).limit(1);
      approver = { kind: "manager", name: manager?.name ?? null };
    } else if (resolved) approver = { kind: "hr", name: null };
  }

  const r = row.request;
  return {
    id: r.id,
    employeeId: r.employeeId,
    employeeName: row.employeeName,
    weekdays: row.weekdays,
    kind: r.kind,
    startsAtNoon: r.startsAtNoon,
    endsAtNoon: r.endsAtNoon,
    startDate: r.startDate as IsoDate,
    endDate: r.endDate as IsoDate,
    workingDays: r.workingDays ?? 0,
    status: r.status,
    revision: r.revision,
    version: r.version,
    note: r.note,
    decisionNote: r.decisionNote,
    recordedBy: r.recordedBy,
    approver,
    canDecide,
    events: (events.rows as Array<Record<string, unknown>>).map((event) => ({
      id: String(event.id),
      revision: Number(event.revision),
      from: (event.from_status as LeaveStatus | null) ?? null,
      to: event.to_status as LeaveStatus,
      actorId: (event.actor_id as string | null) ?? null,
      actorName: (event.actor_name as string | null) ?? null,
      kind: event.kind as LeaveKind,
      startsAtNoon: event.starts_at_noon === true,
      endsAtNoon: event.ends_at_noon === true,
      startDate: String(event.start_date) as IsoDate,
      endDate: String(event.end_date) as IsoDate,
      workingDays: event.working_days === null ? null : Number(event.working_days),
      note: (event.note as string | null) ?? null,
      at: new Date(event.created_at as string).toISOString(),
    })),
  };
}

export type PendingLine = LeaveListRow & { approver: "Your manager" | "HR" | null };

export type TeamAbsence = { employeeId: string; name: string; startDate: IsoDate; endDate: IsoDate; startsAtNoon: boolean; endsAtNoon: boolean };

/**
 * Approved leave of the viewer's team between two dates (names and dates only, from
 * `v_team_absences`). The team is the people who share the viewer's manager and the
 * viewer's direct reports; the viewer is left out.
 */
export async function teamAbsences(viewerId: string, from: IsoDate, to: IsoDate): Promise<TeamAbsence[]> {
  const result = await db().execute(sql`
    SELECT a.employee_id, u.name, to_char(a.start_date, 'YYYY-MM-DD') AS start_date, to_char(a.end_date, 'YYYY-MM-DD') AS end_date, a.starts_at_noon, a.ends_at_noon
    FROM v_team_absences a
    JOIN staff s ON s.user_id = a.employee_id
    JOIN "user" u ON u.id = a.employee_id
    JOIN staff me ON me.user_id = ${viewerId}
    WHERE a.employee_id <> ${viewerId}
      AND s.status = 'active'
      AND a.start_date <= ${to} AND a.end_date >= ${from}
      AND (s.manager_id = ${viewerId} OR (me.manager_id IS NOT NULL AND s.manager_id = me.manager_id))
    ORDER BY a.start_date, u.name, a.starts_at_noon
  `);
  return (result.rows as Array<Record<string, unknown>>).map((row) => ({
    employeeId: String(row.employee_id),
    name: String(row.name),
    startDate: String(row.start_date) as IsoDate,
    endDate: String(row.end_date) as IsoDate,
    startsAtNoon: row.starts_at_noon === true,
    endsAtNoon: row.ends_at_noon === true,
  }));
}

/** The data behind the employee part of the dashboard. */
export async function loadLeaveSummary(employeeId: string, today: IsoDate) {
  const [next] = await db()
    .select(columns)
    .from(leaveRequests)
    .where(and(eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.status, "approved"), gte(leaveRequests.endDate, today)))
    .orderBy(asc(leaveRequests.startDate))
    .limit(1);
  const pending = await db()
    .select(columns)
    .from(leaveRequests)
    .where(and(eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.status, "pending")))
    .orderBy(asc(leaveRequests.startDate));
  const approver = pending.length > 0 ? await resolveApprover(db(), employeeId) : null;
  const lines: PendingLine[] = pending.map((row) => ({ ...toRow(row), approver: approver ? (approver.kind === "manager" ? "Your manager" : "HR") : null }));
  return { next: next ? toRow(next) : null, pending: lines };
}

/** The last few requests of a person, for the profile panel. */
export async function recentLeave(employeeId: string, limit = 5): Promise<LeaveListRow[]> {
  const rows = await db().select(columns).from(leaveRequests).where(eq(leaveRequests.employeeId, employeeId)).orderBy(desc(leaveRequests.startDate), desc(leaveRequests.id)).limit(limit);
  return rows.map(toRow);
}

