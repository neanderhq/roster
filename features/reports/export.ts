import "server-only";
import { sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import type { CsvCell } from "@/lib/csv";
import { withTransaction } from "@/lib/db/tx";
import { throttleEvents } from "@/lib/db/schema";
import { halfDayNote } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";
import { KIND_LABELS } from "@/lib/leave-kinds";
import type { Viewer } from "@/lib/authz/viewer";
import { filterToParams, parsePeople, parseRequestFilter, REQUEST_STATUSES } from "./filter";
import { listBalanceReport, listCompanyRequests, listMyRequests, listTeamRequests, type CompanyRequestRow, type RequestList } from "./queries";

export const REPORT_NAMES = ["requests", "balances", "team-requests", "my-history"] as const;
export type ReportName = (typeof REPORT_NAMES)[number];
export const isReportName = (value: string): value is ReportName => (REPORT_NAMES as readonly string[]).includes(value);

export const EXPORT_LIMIT = 30;
export const EXPORT_WINDOW_MINUTES = 10;

export type Report = {
  header: string[];
  rows: CsvCell[][];
  /** Always one TOTAL row. */
  footer: CsvCell[][];
  /** What the audit row records: the report's parameters, never its data. */
  parameters: Record<string, unknown>;
};

// These files go to the person, their manager or HR, who may all know the kind of leave.
const REQUEST_HEADER = ["Person", "Email", "Department", "Kind", "Start date", "End date", "Half day", "Working days", "Status", "Approver or decider", "Last change"];

const requestRow = (row: CompanyRequestRow): CsvCell[] => [
  row.employeeName,
  row.employeeEmail,
  row.department,
  KIND_LABELS[row.kind],
  row.startDate,
  row.endDate,
  halfDayNote(row),
  row.workingDays,
  row.status,
  row.decidedBy,
  new Date(row.updatedAt).toISOString(),
];

function requestReport(list: RequestList, parameters: Record<string, unknown>): Report {
  const byStatus = REQUEST_STATUSES.filter((status) => list.totals.days[status] > 0)
    .map((status) => `${status}: ${list.totals.days[status]}`)
    .join("; ");
  return {
    header: REQUEST_HEADER,
    rows: list.rows.map(requestRow),
    footer: [["TOTAL", "", "", "", "", "", "", list.totals.totalDays, byStatus, "", ""]],
    parameters,
  };
}

/**
 * Builds a report for the viewer. Authorization is the caller's (the route's policy), and
 * each query checks again, so a report can never be built for the wrong person.
 * `get` reads URL parameters; `today` is the company's date.
 */
export async function buildReport(viewer: Viewer, name: ReportName, get: (key: string) => string[], today: IsoDate): Promise<Report> {
  if (name === "requests") {
    const filter = parseRequestFilter(get);
    return requestReport(await listCompanyRequests(viewer, filter), { filter: Object.fromEntries(filterToParams(filter)) });
  }
  if (name === "team-requests") return requestReport(await listTeamRequests(viewer), {});
  if (name === "my-history") return requestReport(await listMyRequests(viewer), {});

  const requested = Number(get("year")[0]);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : Number(today.slice(0, 4));
  const people = parsePeople(get);
  const rows = await listBalanceReport(viewer, year, today, people);
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
  return {
    header: ["Person", "Email", "Department", "Year", "Allowance", "Opening balance", "Adjustments", "Taken", "Upcoming", "Pending", "Available"],
    rows: rows.map((row) => [row.name, row.email, row.department, year, row.allowance, row.opening, row.adjustments, row.taken, row.upcoming, row.pending, row.available]),
    footer: [["TOTAL", "", "", "", sum((r) => r.allowance), sum((r) => r.opening), sum((r) => r.adjustments), sum((r) => r.taken), sum((r) => r.upcoming), sum((r) => r.pending), sum((r) => r.available)]],
    parameters: people ? { year, people } : { year },
  };
}

/**
 * Counts this download against the viewer's budget for `key` and writes its audit row, in
 * one transaction. Returns false when the viewer is over `limit` within the window.
 */
export async function recordDownload(
  viewer: Viewer,
  { key, limit, windowMinutes, action, entityType, entityId, after }: { key: string; limit: number; windowMinutes: number; action: string; entityType: string; entityId: string; after: Record<string, unknown> },
): Promise<boolean> {
  const now = getClock().now();
  const since = new Date(now.getTime() - windowMinutes * 60_000).toISOString();
  const throttleKey = `${key}:${viewer.userId}`;
  return withTransaction(async (tx) => {
    const result = await tx.execute<{ count: string }>(
      sql`SELECT count(*) AS count FROM throttle_events WHERE key = ${throttleKey} AND created_at > ${since}::timestamptz`,
    );
    if (Number(result.rows[0]?.count ?? 0) >= limit) return false;
    await tx.insert(throttleEvents).values({ key: throttleKey, createdAt: now.toISOString() });
    await writeAudit(tx, { actorId: viewer.userId, action, entityType, entityId, after });
    return true;
  });
}

/** A CSV report download: 30 in 10 minutes per viewer, audited with its parameters. */
export const recordExport = (viewer: Viewer, name: ReportName, parameters: Record<string, unknown>): Promise<boolean> =>
  recordDownload(viewer, {
    key: "export",
    limit: EXPORT_LIMIT,
    windowMinutes: EXPORT_WINDOW_MINUTES,
    action: "export.downloaded",
    entityType: "report",
    entityId: name,
    after: { report: name, ...parameters },
  });
