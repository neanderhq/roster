import "server-only";
import { and, asc, eq, ne, or, sql } from "drizzle-orm";
import { PAGE_SIZE } from "@/components/app/pagination";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { leaveRequests, staff, user } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { usesAllowance, type LeaveKind } from "@/lib/leave-kinds";
import { decideContext, resolveApprover } from "@/features/leave/approver";
import { findRequest } from "@/features/leave/core";
import { companyToday } from "@/features/leave/core";

export type QueueRow = {
  id: string;
  version: number;
  revision: number;
  employeeId: string;
  employeeName: string;
  kind: LeaveKind;
  startDate: IsoDate;
  endDate: IsoDate;
  startsAtNoon: boolean;
  endsAtNoon: boolean;
  workingDays: number;
  /** Available days once this request is decided: its days are already counted as pending. Null when the kind does not use the allowance. */
  availableAfter: number | null;
  /** Teammates with approved leave on overlapping dates (names only). */
  teammatesOff: string[];
  submittedAt: string;
};

export type QueueScope = "mine" | "all";

/**
 * Which pending requests the viewer is shown. A manager sees their direct reports'. HR sees
 * the ones they decide in their own right (their reports, and anyone with no active
 * manager) and, with `scope: "all"`, every pending request except their own.
 */
function visibleTo(viewer: Viewer, scope: QueueScope) {
  if (viewer.role === "hr_admin") {
    const others = ne(leaveRequests.employeeId, viewer.userId);
    if (scope === "all") return others;
    const noActiveManager = sql`NOT EXISTS (SELECT 1 FROM staff m WHERE m.user_id = ${staff.managerId} AND m.status = 'active' AND m.user_id <> ${staff.userId})`;
    return and(others, or(eq(staff.managerId, viewer.userId), noActiveManager));
  }
  if (viewer.role === "manager") return and(eq(staff.managerId, viewer.userId), ne(leaveRequests.employeeId, viewer.userId));
  return sql`false`;
}

/** How many requests wait for the viewer (the number in the navigation). */
export async function approvalCount(viewer: Viewer, scope: QueueScope = "mine"): Promise<number> {
  if (viewer.role === "employee") return 0;
  const [row] = await db()
    .select({ total: sql<number>`count(*)::int` })
    .from(leaveRequests)
    .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
    .where(and(eq(leaveRequests.status, "pending"), visibleTo(viewer, scope)));
  return row?.total ?? 0;
}

/**
 * Pending requests the viewer may decide, oldest first. Notes are never read here.
 */
export async function approvalQueue(
  viewer: Viewer,
  { page = 1, scope = "mine", limit = PAGE_SIZE }: { page?: number; scope?: QueueScope; limit?: number } = {},
): Promise<{ rows: QueueRow[]; total: number; page: number; pageSize: number }> {
  const where = and(eq(leaveRequests.status, "pending"), visibleTo(viewer, scope));

  const [{ total }] = (await db()
    .select({ total: sql<number>`count(*)::int` })
    .from(leaveRequests)
    .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
    .where(where)) as [{ total: number }];

  const base = await db()
    .select({
      id: leaveRequests.id,
      version: leaveRequests.version,
      revision: leaveRequests.revision,
      employeeId: leaveRequests.employeeId,
      employeeName: user.name,
      kind: leaveRequests.kind,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      startsAtNoon: leaveRequests.startsAtNoon,
      endsAtNoon: leaveRequests.endsAtNoon,
      workingDays: leaveRequests.workingDays,
      leaveYear: leaveRequests.leaveYear,
      createdAt: leaveRequests.createdAt,
      managerId: staff.managerId,
      departmentId: staff.departmentId,
    })
    .from(leaveRequests)
    .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
    .innerJoin(user, eq(user.id, leaveRequests.employeeId))
    .where(where)
    .orderBy(asc(leaveRequests.createdAt), asc(leaveRequests.id))
    .limit(limit)
    .offset((Math.max(page, 1) - 1) * limit);

  const rows: QueueRow[] = [];
  for (const row of base) {
    const balance = (
      await db().execute(sql`SELECT available FROM v_balance_summary WHERE staff_id = ${row.employeeId} AND year = ${row.leaveYear}`)
    ).rows[0] as { available: number } | undefined;
    const off = await db().execute(sql`
      SELECT DISTINCT u.name
      FROM v_team_absences a
      JOIN staff s ON s.user_id = a.employee_id
      JOIN "user" u ON u.id = a.employee_id
      WHERE a.employee_id <> ${row.employeeId}
        AND leave_span(a.start_date, a.end_date, a.starts_at_noon, a.ends_at_noon) && leave_span(${row.startDate}::date, ${row.endDate}::date, ${row.startsAtNoon}::boolean, ${row.endsAtNoon}::boolean)
        AND (
          (${row.managerId}::text IS NOT NULL AND s.manager_id = ${row.managerId})
          OR (${row.managerId}::text IS NULL AND ${row.departmentId}::uuid IS NOT NULL AND s.department_id = ${row.departmentId}::uuid)
        )
      ORDER BY u.name
    `);
    rows.push({
      id: row.id,
      version: row.version,
      revision: row.revision,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      kind: row.kind,
      startDate: row.startDate as IsoDate,
      endDate: row.endDate as IsoDate,
      startsAtNoon: row.startsAtNoon,
      endsAtNoon: row.endsAtNoon,
      workingDays: row.workingDays ?? 0,
      availableAfter: usesAllowance(row.kind) ? Number(balance?.available ?? 0) : null,
      teammatesOff: (off.rows as Array<{ name: string }>).map((r) => r.name),
      submittedAt: row.createdAt,
    });
  }
  return { rows, total, page, pageSize: limit };
}

const MISSING = { employeeId: "", status: "", startDate: "" } as const;

/** Loads what the policies need about a request; a missing one gives values no policy accepts for a non-HR caller. */
export async function loadRequestView(requestId: string) {
  const request = await findRequest(db(), requestId);
  return request ?? null;
}

export async function decideContextFor(requestId: string) {
  const request = await loadRequestView(requestId);
  if (!request) return decideContext(MISSING.employeeId, null);
  return decideContext(request.employeeId, await resolveApprover(db(), request.employeeId));
}

export async function requestViewFor(requestId: string) {
  const request = await loadRequestView(requestId);
  if (!request) return { ...MISSING };
  return { employeeId: request.employeeId, status: request.status as string, startDate: request.startDate as string };
}

export async function todayForCompany() {
  return companyToday(db());
}


export type TeamRow = { id: string; name: string; available: number; pending: number; nextLeave: { startDate: IsoDate; endDate: IsoDate } | null };

/** The viewer's active direct reports with this year's balance and their next approved leave. */
export async function teamOverview(viewer: Viewer, year: number, today: IsoDate): Promise<TeamRow[]> {
  if (viewer.role === "employee") return [];
  const result = await db().execute(sql`
    SELECT s.user_id AS id, u.name,
           COALESCE(b.available, (SELECT part_year_allowance(default_allowance(allowance_history, default_annual_allowance, ${year}), ${year}::int, s.start_date) FROM company_settings WHERE id = 1)) AS available,
           COALESCE(b.pending, 0) AS pending,
           to_char(n.start_date, 'YYYY-MM-DD') AS next_start, to_char(n.end_date, 'YYYY-MM-DD') AS next_end
    FROM staff s
    JOIN "user" u ON u.id = s.user_id
    LEFT JOIN v_balance_summary b ON b.staff_id = s.user_id AND b.year = ${year}
    LEFT JOIN LATERAL (
      SELECT start_date, end_date FROM leave_requests r
      WHERE r.employee_id = s.user_id AND r.status = 'approved' AND r.end_date >= ${today}
      ORDER BY r.start_date LIMIT 1
    ) n ON true
    WHERE s.manager_id = ${viewer.userId} AND s.status = 'active'
    ORDER BY u.name
  `);
  return (result.rows as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    available: Number(row.available),
    pending: Number(row.pending),
    nextLeave: row.next_start ? { startDate: String(row.next_start) as IsoDate, endDate: String(row.next_end) as IsoDate } : null,
  }));
}
