import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { PAGE_SIZE } from "@/components/app/pagination";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { leaveRequests, staff, user } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { decideContext, resolveApprover } from "@/features/leave/approver";
import { findRequest } from "@/features/leave/core";
import { companyToday } from "@/features/leave/core";

export type QueueRow = {
  id: string;
  version: number;
  revision: number;
  employeeId: string;
  employeeName: string;
  startDate: IsoDate;
  endDate: IsoDate;
  workingDays: number;
  /** Available days once this request is decided: its days are already counted as pending. */
  availableAfter: number;
  /** Teammates with approved leave on overlapping dates (names only). */
  teammatesOff: string[];
  submittedAt: string;
};

/**
 * Pending requests the viewer may decide, oldest first. HR sees everyone's except their own;
 * a manager sees their direct reports'. Notes are never read here.
 */
export async function approvalQueue(viewer: Viewer, { page = 1 }: { page?: number } = {}): Promise<{ rows: QueueRow[]; total: number; page: number; pageSize: number }> {
  const visible =
    viewer.role === "hr_admin"
      ? ne(leaveRequests.employeeId, viewer.userId)
      : viewer.role === "manager"
        ? and(eq(staff.managerId, viewer.userId), ne(leaveRequests.employeeId, viewer.userId))
        : sql`false`;
  const where = and(eq(leaveRequests.status, "pending"), visible);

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
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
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
    .limit(PAGE_SIZE)
    .offset((Math.max(page, 1) - 1) * PAGE_SIZE);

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
        AND a.start_date <= ${row.endDate} AND a.end_date >= ${row.startDate}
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
      startDate: row.startDate as IsoDate,
      endDate: row.endDate as IsoDate,
      workingDays: row.workingDays ?? 0,
      availableAfter: Number(balance?.available ?? 0),
      teammatesOff: (off.rows as Array<{ name: string }>).map((r) => r.name),
      submittedAt: row.createdAt,
    });
  }
  return { rows, total, page, pageSize: PAGE_SIZE };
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

