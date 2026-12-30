import "server-only";
import { and, asc, eq, ne, or, sql } from "drizzle-orm";
import { resolveApprover } from "@/features/leave/approver";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { deliverySql, type Delivery } from "@/lib/email/state";
import { getClock } from "@/lib/clock";
import { db } from "@/lib/db/client";
import { staff, user } from "@/lib/db/schema";
import type { LeaveKind } from "@/lib/leave-kinds";

export type OwnLine = { id: string; kind: LeaveKind; startDate: string; endDate: string; startsAtNoon: boolean; endsAtNoon: boolean; workingDays: number };
export type OwnRequests = {
  /** Waiting requests, the first days first, each with the moment it began to wait. */
  waiting: Array<OwnLine & { since: string }>;
  /** Who decides them: the manager's name, "HR", or null when there is nobody. */
  approver: string | null;
  /** The newest answer of the last 60 days. */
  decision: (OwnLine & { status: "approved" | "rejected"; at: string; by: string | null }) | null;
};

const own = sql`r.id, r.kind, r.start_date::text AS "startDate", r.end_date::text AS "endDate", r.starts_at_noon AS "startsAtNoon", r.ends_at_noon AS "endsAtNoon", COALESCE(r.working_days, 0)::float8 AS "workingDays"`;

export async function loadOwnRequests(employeeId: string): Promise<OwnRequests> {
  const [waiting, decided] = await Promise.all([
    // An edited request waits anew, from its newest revision on.
    db().execute<OwnRequests["waiting"][number]>(sql`
      SELECT ${own}, COALESCE((SELECT min(e.created_at) FROM leave_request_events e WHERE e.request_id = r.id AND e.revision = r.revision AND e.to_status = 'pending'), r.created_at) AS since
      FROM leave_requests r WHERE r.employee_id = ${employeeId} AND r.status = 'pending' ORDER BY r.start_date, r.id`),
    db().execute<NonNullable<OwnRequests["decision"]>>(sql`
      SELECT ${own}, r.status, r.decided_at AS at, u.name AS by
      FROM leave_requests r LEFT JOIN "user" u ON u.id = r.decided_by
      WHERE r.employee_id = ${employeeId} AND r.status IN ('approved', 'rejected') AND r.decided_at > ${getClock().now().toISOString()}::timestamptz - interval '60 days'
      ORDER BY r.decided_at DESC, r.id LIMIT 1`),
  ]);
  const approver = waiting.rows.length > 0 ? await resolveApprover(db(), employeeId) : null;
  const [manager] = approver?.kind === "manager" ? await db().select({ name: user.name }).from(user).where(eq(user.id, approver.userId)).limit(1) : [];
  const moment = (value: unknown) => new Date(value as string).toISOString();
  return {
    waiting: waiting.rows.map((row) => ({ ...row, since: moment(row.since) })),
    approver: approver ? (manager?.name ?? "HR") : null,
    decision: decided.rows[0] ? { ...decided.rows[0], at: moment(decided.rows[0].at) } : null,
  };
}

export type Teammate = { id: string; name: string; title: string | null; isManager: boolean };

/** The viewer's manager, then the people they lead or, without any, those who share the manager. Active people only. */
export async function loadOwnTeam(viewerId: string): Promise<{ people: Teammate[]; /** Whose reports these are, for the full list. */ lead: string | null }> {
  const [me] = await db()
    .select({ managerId: staff.managerId, leads: sql<boolean>`EXISTS (SELECT 1 FROM staff report WHERE report.manager_id = ${viewerId} AND report.status = 'active')` })
    .from(staff)
    .where(eq(staff.userId, viewerId))
    .limit(1);
  const lead = me?.leads ? viewerId : (me?.managerId ?? null);
  if (!lead) return { people: [], lead: null };
  const rows = await db()
    .select({ id: user.id, name: user.name, title: staff.jobTitle })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(and(eq(staff.status, "active"), ne(staff.userId, viewerId), or(eq(staff.managerId, lead), me?.managerId ? eq(staff.userId, me.managerId) : undefined)))
    .orderBy(asc(user.name), asc(user.id));
  const people = rows.map((row) => ({ ...row, isManager: row.id === me?.managerId }));
  return { people: [...people.filter((person) => person.isManager), ...people.filter((person) => !person.isManager)], lead };
}

export type PendingInvitation = { id: string; name: string; invitedAt: string; expiresAt: string; expired: boolean; delivery: Delivery };

/** People who were invited and have not joined, those whose link ran out first. A cancelled invitation waits for nobody. */
export async function pendingInvitations(viewer: Viewer, limit: number): Promise<{ rows: PendingInvitation[]; total: number }> {
  if (!policies.manageStaff.check(viewer)) return { rows: [], total: 0 };
  const now = getClock().now().toISOString();
  const { rows } = await db().execute<PendingInvitation & { total: number }>(sql`
    SELECT s.user_id AS id, u.name, i.created_at AS "invitedAt", i.expires_at AS "expiresAt", i.expires_at <= ${now}::timestamptz AS expired, ${deliverySql(sql`i.id`)} AS delivery, count(*) OVER ()::int AS total
    FROM staff s
    JOIN "user" u ON u.id = s.user_id
    JOIN LATERAL (SELECT id, created_at, expires_at, revoked_at FROM invitations WHERE staff_id = s.user_id ORDER BY (revoked_at IS NULL) DESC, created_at DESC, id LIMIT 1) i ON true
    WHERE s.status = 'invited' AND i.revoked_at IS NULL
    ORDER BY i.expires_at, u.name LIMIT ${limit}`);
  return { rows: rows.map((row) => ({ id: row.id, name: row.name, expired: row.expired, delivery: row.delivery, invitedAt: new Date(row.invitedAt).toISOString(), expiresAt: new Date(row.expiresAt).toISOString() })), total: rows[0]?.total ?? 0 };
}
