import { parseIsoDate, type IsoDate } from "@/lib/dates/iso";
import { isLeaveKind, type LeaveKind } from "@/lib/leave-kinds";

// Shared by pages, routes and tests. No server-only imports.

export const REQUEST_STATUSES = ["pending", "approved", "rejected", "withdrawn", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type RequestFilter = {
  statuses?: RequestStatus[];
  kinds?: LeaveKind[];
  departmentId?: string;
  /** Only these people. An empty list means none of them could be read, so nobody. */
  personIds?: string[];
  /** Requests that overlap the range [from, to]. Either end may be missing. */
  from?: IsoDate;
  to?: IsoDate;
  year?: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How many people one download can name. More than that is everyone, or a department. */
export const MAX_PEOPLE = 100;

/**
 * The people asked for by name, or undefined for everyone. What cannot be read is dropped, but never
 * turns a short list into everyone.
 */
export function parsePeople(get: (key: string) => string[]): string[] | undefined {
  const given = get("person").flatMap((value) => value.split(",")).filter(Boolean);
  return given.length > 0 ? [...new Set(given.filter((id) => /^[\w-]{1,100}$/.test(id)))].slice(0, MAX_PEOPLE) : undefined;
}

/** Reads a filter from URL parameters. Unknown or malformed values are dropped, not errors. */
export function parseRequestFilter(get: (key: string) => string[]): RequestFilter {
  const filter: RequestFilter = {};
  // "status=a&status=b" (a form) and "status=a,b" (a pagination link) mean the same.
  const statuses = get("status").flatMap((value) => value.split(",")).filter((value): value is RequestStatus => (REQUEST_STATUSES as readonly string[]).includes(value));
  if (statuses.length > 0) filter.statuses = [...new Set(statuses)];
  const kinds = get("kind").flatMap((value) => value.split(",")).filter(isLeaveKind);
  if (kinds.length > 0) filter.kinds = [...new Set(kinds)];
  const dept = get("dept")[0];
  if (dept && UUID.test(dept)) filter.departmentId = dept;
  const people = parsePeople(get);
  if (people) filter.personIds = people;
  const from = parseIsoDate(get("from")[0]);
  if (from) filter.from = from;
  const to = parseIsoDate(get("to")[0]);
  if (to) filter.to = to;
  const year = Number(get("year")[0]);
  if (Number.isInteger(year) && year >= 2000 && year <= 2100) filter.year = year;
  return filter;
}

/** The filter as URL parameters, in a stable order. */
export function filterToParams(filter: RequestFilter): URLSearchParams {
  const params = new URLSearchParams();
  for (const status of filter.statuses ?? []) params.append("status", status);
  for (const kind of filter.kinds ?? []) params.append("kind", kind);
  if (filter.departmentId) params.set("dept", filter.departmentId);
  if (filter.personIds) params.set("person", filter.personIds.join(","));
  if (filter.from) params.set("from", filter.from);
  if (filter.to) params.set("to", filter.to);
  if (filter.year) params.set("year", String(filter.year));
  return params;
}
