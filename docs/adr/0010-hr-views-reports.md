# 0010. HR views, calendar, reports and email admin

## Status

Accepted. Builds on ADR 0008 and ADR 0009.

## Context

HR needs to see every request, the whole company needs to see who is away without seeing why,
and numbers must be the same wherever they appear: on a screen, in a file, in a balance view.

## Decision

- **One query for every request list.** `features/reports/queries.ts` builds the rows and
  the totals for the HR overview, the manager's team report and a person's own history from
  one function. The totals are SQL aggregates over the same filter, so a file's TOTAL row is
  checked against its own rows rather than being the sum of them.
- **Filters live in the URL and are plain forms.** `/admin/leave` and `/admin/exports` are
  server-rendered GET forms. Several statuses travel as repeated or comma-separated values.
- **Reports are a route, not a page.** `app/api/exports/[report]/route.ts` has one policy,
  `downloadReport`, that decides per report name: `requests` and `balances` for HR,
  `team-requests` for managers (their direct reports only), `my-history` for everyone. An
  unknown name or a failed check is a bare 404.
- **The CSV is written by `lib/csv.ts`**, not a library: a BOM, CRLF lines, quoting, and a
  formula guard that prefixes `'` to text starting with `= + - @`, a tab or a carriage return.
  Numbers are written as numbers. Rows are streamed in chunks.
- **Downloads are counted and audited.** Each download writes an `export.downloaded` audit row
  with the report name and parameters (never rows) and a `throttle_events` row; 30 in 10
  minutes per person, then 429.
- **The calendar reads only `v_team_absences`.** The type it returns has no note field.
  Employees see themselves, their manager and their peers; managers add their reports; HR
  sees everyone and may filter by department. Pages are `force-dynamic`.
- **Email retry reuses the outbox.** "Retry now" puts a failed or dead row back to pending,
  due now (a dead row's attempts are reset), and drains it. The provider idempotency key does
  not change, so a double press or a race with the background job sends once. A row whose
  payload was cleared is reported as expired.
- **Recipients are masked on the page** (`a***@roster.test`).

## Consequences

No migration was needed. There is no CSV library dependency to pin. The person picker on the
overview is a plain select, which is fine at this company size and would need a combobox with
search beyond a few hundred people.
