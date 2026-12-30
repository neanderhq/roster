import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getClock } from "@/lib/clock";
import { companySettings, holidays, leaveRequests, staff } from "@/lib/db/schema";
import { parseIsoDate, compare, type IsoDate } from "@/lib/dates/iso";
import { leaveYear, sameLeaveYear } from "@/lib/dates/leave-year";
import { today as todayIn } from "@/lib/dates/today";
import { formatDay } from "@/lib/dates/format";
import { countWorkingDays, FULL_WEEK, type HalfDays } from "@/lib/dates/working-days";
import { usesAllowance, type LeaveKind } from "@/lib/leave-kinds";
import { DomainError, mapPgError } from "@/lib/errors";
import type { Tx } from "@/lib/db/tx";
import { resolveApprover, type Approver, type Executor } from "./approver";

export type LeaveRow = typeof leaveRequests.$inferSelect;
export type LeaveStatus = LeaveRow["status"];

export type LeaveSummary = {
  id: string;
  employeeId: string;
  status: LeaveStatus;
  revision: number;
  version: number;
  startDate: IsoDate;
  endDate: IsoDate;
  workingDays: number;
  /** True when nothing was written because the same change had already been made. */
  replay: boolean;
};

export function summarize(row: LeaveRow, replay = false): LeaveSummary {
  return {
    id: row.id,
    employeeId: row.employeeId,
    status: row.status,
    revision: row.revision,
    version: row.version,
    startDate: row.startDate as IsoDate,
    endDate: row.endDate as IsoDate,
    workingDays: row.workingDays ?? 0,
    replay,
  };
}

/** Maps database errors (overlap, ...) to domain errors; anything else is rethrown. */
export function rethrowMapped(error: unknown): never {
  throw mapPgError(error) ?? error;
}

/** The app clock as an ISO instant. Rows take their timestamps from it, so replayed history keeps its dates. */
export const nowIso = (): string => getClock().now().toISOString();

/** Today in the company timezone, from the app clock. */
export async function companyToday(executor: Executor): Promise<IsoDate> {
  const [row] = await executor.select({ timezone: companySettings.timezone }).from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!row) throw new Error("company_settings row is missing");
  return todayIn(row.timezone, getClock());
}

export async function loadHolidaysIn(executor: Executor): Promise<ReadonlySet<IsoDate>> {
  const rows = await executor.select({ date: holidays.date }).from(holidays);
  return new Set(rows.map((row) => row.date as IsoDate));
}

/** The weekdays a person works, "12345" for Monday to Friday, and their first day when HR entered one. */
export async function loadEmployment(executor: Executor, employeeId: string): Promise<{ weekdays: string; startDate: IsoDate | null }> {
  const [row] = await executor.select({ weekdays: staff.workingWeekdays, startDate: staff.startDate }).from(staff).where(eq(staff.userId, employeeId)).limit(1);
  return { weekdays: row?.weekdays ?? FULL_WEEK, startDate: (row?.startDate ?? null) as IsoDate | null };
}

export type DateRange = { start: IsoDate; end: IsoDate; year: number } & Required<HalfDays>;

/** INVALID_DATES, PAST_DATE and CROSSES_YEAR, in that order. */
export function parseRange(input: { startDate: string; endDate: string } & HalfDays, today: IsoDate, { skipPast = false }: { skipPast?: boolean } = {}): DateRange {
  const start = parseIsoDate(input.startDate);
  const end = parseIsoDate(input.endDate);
  const { startsAtNoon = false, endsAtNoon = false } = input;
  if (!start || !end || compare(end, start) < 0) {
    throw new DomainError("INVALID_DATES", "Choose real dates, with the end on or after the start", { endDate: ["End on or after the start"] });
  }
  if (start === end && startsAtNoon && endsAtNoon) throw new DomainError("INVALID_DATES", "Choose the morning, the afternoon or the whole day");
  if (!skipPast && compare(start, today) < 0) {
    throw new DomainError("PAST_DATE", "Leave must start today or later", { startDate: ["Choose today or a later date"] });
  }
  if (!sameLeaveYear(start, end)) {
    throw new DomainError("CROSSES_YEAR", "Leave cannot run across two leave years. Submit one request for each year", { endDate: ["Stay inside one year"] });
  }
  return { start, end, year: leaveYear(start), startsAtNoon, endsAtNoon };
}

export type Priced = { days: number; excludedWeekends: number; excludedHolidays: IsoDate[]; approver: Approver };

/** Leave before the first day, NO_WORKING_DAYS, then NO_APPROVER. */
export async function priceRange(executor: Executor, employeeId: string, range: DateRange, holidaySet: ReadonlySet<IsoDate>): Promise<Priced> {
  const { weekdays, startDate } = await loadEmployment(executor, employeeId);
  if (startDate && compare(range.start, startDate) < 0) {
    const message = `Leave can start on the first day at work, ${formatDay(startDate)} ${startDate.slice(0, 4)}, or later`;
    throw new DomainError("INVALID_DATES", message, { startDate: [message] });
  }
  const count = countWorkingDays(range.start, range.end, holidaySet, { ...range, weekdays });
  if (count.days <= 0) {
    throw new DomainError("NO_WORKING_DAYS", "These dates have no working days (days off and company holidays do not count)", { startDate: ["Include a working day"] });
  }
  const approver = await resolveApprover(executor, employeeId);
  if (!approver) throw new DomainError("NO_APPROVER", "Nobody can approve your leave yet. An HR admin needs to choose a manager for you");
  return { ...count, approver };
}

/** The days a request takes from the allowance. */
export const fromAllowance = (request: { kind: LeaveKind; workingDays: number | null }): number => (usesAllowance(request.kind) ? (request.workingDays ?? 0) : 0);

export function insufficient(days: number, available: number): DomainError {
  return new DomainError("INSUFFICIENT_BALANCE", `This needs ${days} day${days === 1 ? "" : "s"} and you have ${available} available`, { endDate: ["Not enough days"] }, { days, available });
}

/** Appends a history row. A repeat of the same (request, revision, status) is ignored. */
export async function insertEvent(
  tx: Tx,
  event: { request: Pick<LeaveRow, "id" | "revision" | "kind" | "startDate" | "endDate" | "startsAtNoon" | "endsAtNoon" | "workingDays">; from: LeaveStatus | null; to: LeaveStatus; actorId: string | null; note?: string | null },
): Promise<boolean> {
  const result = await tx.execute(sql`
    INSERT INTO leave_request_events (request_id, revision, from_status, to_status, actor_id, kind, start_date, end_date, starts_at_noon, ends_at_noon, working_days, note, created_at)
    VALUES (${event.request.id}, ${event.request.revision}, ${event.from}, ${event.to}, ${event.actorId}, ${event.request.kind}, ${event.request.startDate}, ${event.request.endDate}, ${event.request.startsAtNoon}, ${event.request.endsAtNoon}, ${event.request.workingDays}, ${event.note ?? null}, ${nowIso()}::timestamptz)
    ON CONFLICT DO NOTHING
  `);
  return (result.rowCount ?? 0) > 0;
}

export async function findByKey(executor: Executor, employeeId: string, key: string): Promise<LeaveRow | undefined> {
  const [row] = await executor
    .select()
    .from(leaveRequests)
    .where(and(eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.idempotencyKey, key)))
    .limit(1);
  return row;
}

export async function findRequest(executor: Executor, id: string): Promise<LeaveRow | undefined> {
  const [row] = await executor.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
  return row;
}

/** The auditable view of a request: kind, dates, days and status, never the note. Only HR reads it. */
export const auditShape = (row: Pick<LeaveRow, "kind" | "startsAtNoon" | "endsAtNoon" | "startDate" | "endDate" | "workingDays" | "status" | "revision">) => ({
  kind: row.kind,
  startDate: row.startDate,
  endDate: row.endDate,
  ...(row.startsAtNoon ? { startsAtNoon: true } : {}),
  ...(row.endsAtNoon ? { endsAtNoon: true } : {}),
  workingDays: row.workingDays,
  status: row.status,
  revision: row.revision,
});
