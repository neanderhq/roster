import { parseIsoDate, type IsoDate } from "@/lib/dates/iso";

// Shared by pages, routes and tests. No server-only imports.

export const REQUEST_STATUSES = ["pending", "approved", "rejected", "withdrawn", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type RequestFilter = {
  statuses?: RequestStatus[];
  departmentId?: string;
  personId?: string;
  /** Requests that overlap the range [from, to]. Either end may be missing. */
  from?: IsoDate;
  to?: IsoDate;
  year?: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads a filter from URL parameters. Unknown or malformed values are dropped, not errors. */
export function parseRequestFilter(get: (key: string) => string[]): RequestFilter {
  const filter: RequestFilter = {};
  // "status=a&status=b" (a form) and "status=a,b" (a pagination link) mean the same.
  const statuses = get("status").flatMap((value) => value.split(",")).filter((value): value is RequestStatus => (REQUEST_STATUSES as readonly string[]).includes(value));
  if (statuses.length > 0) filter.statuses = [...new Set(statuses)];
  const dept = get("dept")[0];
  if (dept && UUID.test(dept)) filter.departmentId = dept;
  const person = get("person")[0];
  if (person && /^[\w-]{1,100}$/.test(person)) filter.personId = person;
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
  if (filter.departmentId) params.set("dept", filter.departmentId);
  if (filter.personId) params.set("person", filter.personId);
  if (filter.from) params.set("from", filter.from);
  if (filter.to) params.set("to", filter.to);
  if (filter.year) params.set("year", String(filter.year));
  return params;
}
