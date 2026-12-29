import "server-only";
import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { PAGE_SIZE } from "@/components/app/pagination";
import { policies } from "@/lib/authz/policies";
import { relationTo } from "@/lib/authz/relationship";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { balanceAdjustments, leaveRequests, staff, user } from "@/lib/db/schema";
import { compare, type IsoDate } from "@/lib/dates/iso";
import { countWorkingDays } from "@/lib/dates/working-days";
import { partYear } from "@/lib/allowance";
import { LEAVE_KINDS, usesAllowance, type LeaveKind } from "@/lib/leave-kinds";
import { companyDefault } from "@/features/settings/queries";
import { loadHolidaySet } from "@/features/holidays/queries";

export type BreakdownLine = {
  id: string;
  startDate: IsoDate;
  endDate: IsoDate;
  workingDays: number;
  status: "approved" | "pending";
  /** True for approved leave that has ended by `today`; false for leave still to come. */
  taken: boolean;
  /** Holidays inside the range that were not counted. */
  holidaysExcluded: number;
};

export type AdjustmentLine = { id: string; deltaDays: number; reason: string; createdAt: string; actorName: string };

export type BalanceView = {
  staffId: string;
  year: number;
  hasEntitlement: boolean;
  version: number | null;
  allowance: number;
  opening: number;
  /** The part of the opening balance that came from the year before. */
  carriedOver: number;
  adjustments: number;
  adjustmentLines: AdjustmentLine[];
  /** Approved days: `usedTaken + usedUpcoming`. Taken means the request ended on or before today. */
  used: number;
  usedTaken: number;
  usedUpcoming: number;
  pending: number;
  available: number;
  /** Approved days of each kind that does not use the allowance, when there are any. */
  otherKinds: Array<{ kind: LeaveKind; days: number }>;
  /** The requests that use the allowance. */
  breakdown: BreakdownLine[];
};

/**
 * One person's balance for a year, with the rows behind every figure. `today` is an ISO date
 * in the company timezone. Returns null when the viewer may not see this person's leave
 * (the caller answers 404).
 */
export async function getBalance(viewer: Viewer, staffId: string, year: number, today: IsoDate): Promise<BalanceView | null> {
  const relation = await relationTo(viewer, staffId);
  if (!policies.viewLeave.check(viewer, { relation })) return null;
  return loadBalance(staffId, year, today);
}

/** The same figures without the viewer check, for callers that already authorized (HR pages). */
export async function loadBalance(staffId: string, year: number, today: IsoDate): Promise<BalanceView | null> {
  const [person] = await db().select({ id: staff.userId, weekdays: staff.workingWeekdays, startDate: staff.startDate }).from(staff).where(eq(staff.userId, staffId)).limit(1);
  if (!person) return null;

  const summary = (
    await db().execute(sql`
      SELECT s.allowance, s.opening, s.adjustments, s.used, s.pending, s.available, e.version, e.carried_over
      FROM v_balance_summary s
      JOIN leave_entitlements e ON e.staff_id = s.staff_id AND e.year = s.year
      WHERE s.staff_id = ${staffId} AND s.year = ${year}
    `)
  ).rows[0] as Record<string, unknown> | undefined;

  const fallback = partYear(await companyDefault(year), year, person.startDate);

  const [adjustmentRows, requestRows, holidays] = await Promise.all([
    db()
      .select({
        id: balanceAdjustments.id,
        deltaDays: balanceAdjustments.deltaDays,
        reason: balanceAdjustments.reason,
        createdAt: balanceAdjustments.createdAt,
        actorName: user.name,
      })
      .from(balanceAdjustments)
      .innerJoin(user, eq(user.id, balanceAdjustments.actorId))
      .where(and(eq(balanceAdjustments.staffId, staffId), eq(balanceAdjustments.year, year)))
      .orderBy(asc(balanceAdjustments.createdAt), asc(balanceAdjustments.id)),
    db()
      .select({
        id: leaveRequests.id,
        kind: leaveRequests.kind,
        startDate: leaveRequests.startDate,
        endDate: leaveRequests.endDate,
        workingDays: leaveRequests.workingDays,
        status: leaveRequests.status,
      })
      .from(leaveRequests)
      .where(and(eq(leaveRequests.employeeId, staffId), eq(leaveRequests.leaveYear, year), inArray(leaveRequests.status, ["approved", "pending"])))
      .orderBy(asc(leaveRequests.startDate)),
    loadHolidaySet(),
  ]);

  const breakdown: BreakdownLine[] = requestRows.filter((row) => usesAllowance(row.kind)).map((row) => {
    const start = row.startDate as IsoDate;
    const end = row.endDate as IsoDate;
    return {
      id: row.id,
      startDate: start,
      endDate: end,
      workingDays: row.workingDays ?? 0,
      status: row.status as "approved" | "pending",
      taken: row.status === "approved" && compare(end, today) <= 0,
      holidaysExcluded: countWorkingDays(start, end, holidays, person).excludedHolidays.length,
    };
  });
  const usedTaken = breakdown.filter((line) => line.status === "approved" && line.taken).reduce((sum, line) => sum + line.workingDays, 0);
  const usedUpcoming = breakdown.filter((line) => line.status === "approved" && !line.taken).reduce((sum, line) => sum + line.workingDays, 0);

  return {
    staffId,
    year,
    hasEntitlement: !!summary,
    version: summary ? Number(summary.version) : null,
    allowance: summary ? Number(summary.allowance) : fallback,
    opening: summary ? Number(summary.opening) : 0,
    carriedOver: Number(summary?.carried_over ?? 0),
    adjustments: summary ? Number(summary.adjustments) : 0,
    adjustmentLines: adjustmentRows,
    used: usedTaken + usedUpcoming,
    usedTaken,
    usedUpcoming,
    pending: breakdown.filter((line) => line.status === "pending").reduce((sum, line) => sum + line.workingDays, 0),
    available: summary ? Number(summary.available) : fallback,
    otherKinds: LEAVE_KINDS.filter((kind) => !usesAllowance(kind))
      .map((kind) => ({ kind, days: requestRows.filter((row) => row.kind === kind && row.status === "approved").reduce((sum, row) => sum + (row.workingDays ?? 0), 0) }))
      .filter((item) => item.days > 0),
    breakdown,
  };
}

export type BalanceRow = {
  staffId: string;
  name: string;
  email: string;
  department: string | null;
  hasEntitlement: boolean;
  allowance: number;
  opening: number;
  adjustments: number;
  used: number;
  pending: number;
  available: number;
};

/** HR's table of everyone's balances for a year. People with no entitlement row show the company default. */
export async function listBalances(
  viewer: Viewer,
  params: { year: number; departmentId?: string; q?: string; page: number },
): Promise<{ rows: BalanceRow[]; total: number }> {
  if (!policies.manageLeaveSettings.check(viewer)) return { rows: [], total: 0 };
  const conditions: SQL[] = [inArray(staff.status, ["active", "invited"])];
  const term = params.q?.trim().slice(0, 100);
  if (term) {
    const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(or(ilike(user.name, pattern), ilike(user.email, pattern))!);
  }
  if (params.departmentId && /^[0-9a-f-]{36}$/i.test(params.departmentId)) conditions.push(eq(staff.departmentId, params.departmentId));
  const where = and(...conditions);

  const defaultAllowance = sql`part_year_allowance(${await companyDefault(params.year)}::int, ${params.year}::int, staff.start_date)`;

  const [countRow] = (
    await db().execute(sql`
      SELECT count(*)::int AS total FROM staff
      JOIN "user" ON "user".id = staff.user_id
      WHERE ${where}
    `)
  ).rows as Array<{ total: number }>;

  const result = await db().execute(sql`
    SELECT staff.user_id AS staff_id, "user".name, "user".email, departments.name AS department,
           (s.staff_id IS NOT NULL) AS has_entitlement,
           COALESCE(s.allowance, ${defaultAllowance}) AS allowance,
           COALESCE(s.opening, 0) AS opening,
           COALESCE(s.adjustments, 0) AS adjustments,
           COALESCE(s.used, 0) AS used,
           COALESCE(s.pending, 0) AS pending,
           COALESCE(s.available, ${defaultAllowance}) AS available
    FROM staff
    JOIN "user" ON "user".id = staff.user_id
    LEFT JOIN departments ON departments.id = staff.department_id
    LEFT JOIN v_balance_summary s ON s.staff_id = staff.user_id AND s.year = ${params.year}
    WHERE ${where}
    ORDER BY "user".name ASC, staff.user_id ASC
    LIMIT ${PAGE_SIZE} OFFSET ${(params.page - 1) * PAGE_SIZE}
  `);

  return {
    rows: (result.rows as Array<Record<string, unknown>>).map((row) => ({
      staffId: String(row.staff_id),
      name: String(row.name),
      email: String(row.email),
      department: (row.department as string | null) ?? null,
      hasEntitlement: row.has_entitlement === true,
      allowance: Number(row.allowance),
      opening: Number(row.opening),
      adjustments: Number(row.adjustments),
      used: Number(row.used),
      pending: Number(row.pending),
      available: Number(row.available),
    })),
    total: countRow?.total ?? 0,
  };
}

/** The first leave year with a stored allowance or a request. */
export async function firstLeaveYear(): Promise<number | null> {
  const [row] = (await db().execute(sql`SELECT LEAST((SELECT min(year) FROM leave_entitlements), (SELECT min(leave_year) FROM leave_requests)) AS year`)).rows as Array<{ year: number | null }>;
  return row?.year ?? null;
}
