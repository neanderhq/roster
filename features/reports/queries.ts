import "server-only";
import { and, count, desc, eq, gte, inArray, lte, sql, sum, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { PAGE_SIZE } from "@/components/app/pagination";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { personChoice } from "@/features/directory/choice";
import { db } from "@/lib/db/client";
import { departments, leaveRequests, staff, user } from "@/lib/db/schema";
import { companyDefault } from "@/features/settings/queries";
import { DomainError } from "@/lib/errors";
import type { IsoDate } from "@/lib/dates/iso";
import type { LeaveKind } from "@/lib/leave-kinds";
import { REQUEST_STATUSES, type RequestFilter, type RequestStatus } from "./filter";

export type CompanyRequestRow = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  department: string | null;
  kind: LeaveKind;
  startDate: IsoDate;
  endDate: IsoDate;
  startsAtNoon: boolean;
  endsAtNoon: boolean;
  workingDays: number;
  status: RequestStatus;
  /** Who decided it, who it is waiting for, or "Recorded by …" for leave HR entered. */
  decidedBy: string;
  updatedAt: string;
  version: number;
};

export type RequestTotals = {
  count: number;
  days: Record<RequestStatus, number>;
  totalDays: number;
};

export type RequestList = { rows: CompanyRequestRow[]; total: number; totals: RequestTotals };

const employee = alias(user, "employee");
const decider = alias(user, "decider");
const recorder = alias(user, "recorder");
const managerUser = alias(user, "manager_user");
const managerStaff = alias(staff, "manager_staff");

function conditions(filter: RequestFilter): SQL[] {
  const where: SQL[] = [];
  if (filter.statuses?.length) where.push(inArray(leaveRequests.status, filter.statuses));
  if (filter.kinds?.length) where.push(inArray(leaveRequests.kind, filter.kinds));
  if (filter.departmentId) where.push(eq(staff.departmentId, filter.departmentId));
  if (filter.personIds) where.push(inArray(leaveRequests.employeeId, filter.personIds));
  if (filter.to) where.push(lte(leaveRequests.startDate, filter.to));
  if (filter.from) where.push(gte(leaveRequests.endDate, filter.from));
  if (filter.year) where.push(eq(leaveRequests.leaveYear, filter.year));
  return where;
}

/**
 * The rows and totals for any set of requests. Every report and screen goes through here,
 * so a total on the page is the same number that ends up in the file for the same filter.
 * `base` narrows to the people the caller may see; `page` is omitted for exports.
 */
async function selectRequests(base: SQL[], filter: RequestFilter, page?: number): Promise<RequestList> {
  const where = and(...base, ...conditions(filter));
  const from = db()
    .select({
      id: leaveRequests.id,
      employeeId: leaveRequests.employeeId,
      employeeName: employee.name,
      employeeEmail: employee.email,
      department: departments.name,
      kind: leaveRequests.kind,
      startsAtNoon: leaveRequests.startsAtNoon,
      endsAtNoon: leaveRequests.endsAtNoon,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      workingDays: leaveRequests.workingDays,
      status: leaveRequests.status,
      decidedByName: decider.name,
      recordedByName: recorder.name,
      managerName: managerUser.name,
      managerStatus: managerStaff.status,
      updatedAt: leaveRequests.updatedAt,
      version: leaveRequests.version,
    })
    .from(leaveRequests)
    .innerJoin(employee, eq(employee.id, leaveRequests.employeeId))
    .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
    .leftJoin(departments, eq(departments.id, staff.departmentId))
    .leftJoin(decider, eq(decider.id, leaveRequests.decidedBy))
    .leftJoin(recorder, eq(recorder.id, leaveRequests.recordedBy))
    .leftJoin(managerUser, eq(managerUser.id, staff.managerId))
    .leftJoin(managerStaff, eq(managerStaff.userId, staff.managerId))
    .where(where)
    .orderBy(desc(leaveRequests.startDate), desc(leaveRequests.id));
  const [rows, totalRows] = await Promise.all([
    page === undefined ? from : from.limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db()
      .select({ status: leaveRequests.status, count: count(), days: sum(leaveRequests.workingDays) })
      .from(leaveRequests)
      .innerJoin(staff, eq(staff.userId, leaveRequests.employeeId))
      .where(where)
      .groupBy(leaveRequests.status),
  ]);

  const days = Object.fromEntries(REQUEST_STATUSES.map((status) => [status, 0])) as Record<RequestStatus, number>;
  let total = 0;
  for (const row of totalRows) {
    days[row.status] = Number(row.days ?? 0);
    total += row.count;
  }
  return {
    rows: rows.map((row) => ({
      id: row.id,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      employeeEmail: row.employeeEmail,
      department: row.department,
      kind: row.kind,
      startsAtNoon: row.startsAtNoon,
      endsAtNoon: row.endsAtNoon,
      startDate: row.startDate as IsoDate,
      endDate: row.endDate as IsoDate,
      workingDays: row.workingDays ?? 0,
      status: row.status,
      decidedBy: row.recordedByName
        ? `Recorded by ${row.recordedByName}`
        : row.decidedByName ?? (row.status === "pending" ? (row.managerName && row.managerStatus === "active" ? row.managerName : "HR") : ""),
      updatedAt: row.updatedAt,
      version: row.version,
    })),
    total,
    totals: { count: total, days, totalDays: Object.values(days).reduce((a, b) => a + b, 0) },
  };
}

function requireHr(viewer: Viewer): void {
  if (!policies.exportCompanyReports.check(viewer)) throw new DomainError("FORBIDDEN", "Not allowed");
}

/** HR's view of every request that matches the filter. The page and the CSV both call this. */
export async function listCompanyRequests(viewer: Viewer, filter: RequestFilter, options: { page?: number } = {}): Promise<RequestList> {
  requireHr(viewer);
  return selectRequests([], filter, options.page);
}

/** The viewer's direct reports' requests (managers and HR). */
export async function listTeamRequests(viewer: Viewer, filter: RequestFilter = {}): Promise<RequestList> {
  if (!policies.exportTeamReport.check(viewer)) throw new DomainError("FORBIDDEN", "Not allowed");
  return selectRequests([eq(staff.managerId, viewer.userId)], filter);
}

/** The viewer's own requests, every year. */
export async function listMyRequests(viewer: Viewer): Promise<RequestList> {
  if (!policies.exportOwnHistory.check(viewer)) throw new DomainError("FORBIDDEN", "Not allowed");
  return selectRequests([eq(leaveRequests.employeeId, viewer.userId)], {});
}

export type BalanceReportRow = {
  staffId: string;
  name: string;
  email: string;
  department: string | null;
  allowance: number;
  opening: number;
  adjustments: number;
  taken: number;
  upcoming: number;
  pending: number;
  available: number;
};

/** Named people are always in it, also after they left. Everyone's balance for one year, as on the Balances page: without an allowance of their own, people have the company default. Approved days split into taken and upcoming as of `today`. */
export async function listBalanceReport(viewer: Viewer, year: number, today: IsoDate, people?: string[]): Promise<BalanceReportRow[]> {
  requireHr(viewer);
  if (people?.length === 0) return [];
  const wanted = people ? sql`s.user_id IN (${sql.join(people.map((id) => sql`${id}`), sql`, `)})` : sql`vb.staff_id IS NOT NULL OR s.status IN ('active', 'invited')`;
  const fallback = sql`part_year_allowance(${await companyDefault(year)}::int, ${year}::int, s.start_date)`;
  const result = await db().execute<{
    staff_id: string;
    name: string;
    email: string;
    department: string | null;
    allowance: number;
    opening: number;
    adjustments: number;
    used: number;
    taken: number;
    pending: number;
    available: number;
  }>(sql`
    SELECT s.user_id AS staff_id, u.name, u.email, d.name AS department,
           COALESCE(vb.allowance, ${fallback}) AS allowance, COALESCE(vb.opening, 0) AS opening, COALESCE(vb.adjustments, 0) AS adjustments,
           COALESCE(vb.used, 0) AS used, COALESCE(vb.pending, 0) AS pending, COALESCE(vb.available, ${fallback}) AS available,
           COALESCE((
             SELECT sum(r.working_days) FROM leave_requests r
             WHERE r.employee_id = s.user_id AND r.leave_year = ${year} AND r.status = 'approved' AND uses_allowance(r.kind) AND r.end_date <= ${today}::date
           ), 0) AS taken
    FROM staff s
    JOIN "user" u ON u.id = s.user_id
    LEFT JOIN v_balance_summary vb ON vb.staff_id = s.user_id AND vb.year = ${year}
    LEFT JOIN departments d ON d.id = s.department_id
    WHERE ${wanted}
    ORDER BY u.name, s.user_id
  `);
  return result.rows.map((row) => ({
    staffId: row.staff_id,
    name: row.name,
    email: row.email,
    department: row.department,
    allowance: row.allowance,
    opening: row.opening,
    adjustments: row.adjustments,
    taken: row.taken,
    upcoming: row.used - row.taken,
    pending: row.pending,
    available: row.available,
  }));
}

export type PersonOption = { id: string; name: string; email: string; detail: string | null; status: "active" | "invited" | "deactivated" };

/** Everyone who has ever had leave or an entitlement, for the person pickers (HR only). */
export async function listPeopleOptions(viewer: Viewer): Promise<PersonOption[]> {
  requireHr(viewer);
  return db()
    .select({ ...personChoice, status: staff.status })
    .from(user)
    .innerJoin(staff, eq(staff.userId, user.id))
    .where(inArray(staff.status, ["active", "invited", "deactivated"]))
    .orderBy(user.name);
}
