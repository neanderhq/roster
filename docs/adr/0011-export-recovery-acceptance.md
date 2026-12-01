# 0011. Business export, recovery and the acceptance suite

## Status

Accepted. Builds on ADR 0010.

## Context

The company's data must survive the loss of the database or of the hosting account, and the
release candidate must be proven against the whole 100-person synthetic company, not only by
feature tests.

## Decision

- **One export builder, two callers.** `features/export/build.ts` writes the ZIP for the HR
  download (`GET /api/exports/business`, policy `exportBusinessData`) and for
  `pnpm data:export`. Every file is read inside one `REPEATABLE READ READ ONLY` transaction
  with `TimeZone` set to UTC, so the files describe one moment and timestamps restore exactly.
  `manifest.json` is written last with a row count and SHA-256 per file and the latest
  migration hash as `schemaVersion`. Migration `0011` lets `roster_app` read that one table.
- **What is exported is a list, and so is what is not.** `features/export/files.ts` holds the
  query for each file and `EXCLUDED_TABLES` (credentials, sessions, tokens, invitations, the
  outbox, import working rows, throttle events). A unit test checks no query names an excluded
  table; a database test checks no header looks like a secret and that a seeded session token
  and password hash appear in no file.
- **Reversible CSV cells.** The export uses the same CSV writer as the reports, formula guard
  included. Text that already starts with an apostrophe gets one more, so the restore strips
  exactly one and every value comes back unchanged. An empty cell restores as NULL.
- **Restore writes through the constraints.** `features/export/restore.ts` checks every
  checksum and row count, refuses a database with staff or on another schema version, and then
  inserts in dependency order in one transaction with `json_populate_recordset`. No trigger or
  constraint is disabled. Staff come back `invited` (deactivated people keep their dates); the
  fallback approver is cleared because it must be an active HR admin; a `system.restored` audit
  row records the manifest. `--send-invites` then invites everyone, HR admins in their own first
  batch.
- **Verify compares counts and balances.** `pnpm data:verify` compares each table's rows with
  the manifest (audit rows written after the export are not counted) and `v_balance_summary`
  with `balances_summary.csv` row by row, and exits 1 on any difference.
- **Throttled like the reports.** `recordDownload` in `features/reports/export.ts` now serves
  both the CSV reports (30 per 10 minutes) and the business export (5 per hour), each audited.
- **Maintenance mode** keeps its single check in the wrappers; the message is "Roster is
  read-only for maintenance", and signed-in pages show a banner.
- **Refusals are real 404s.** A `loading.tsx` streams a 200 before the page runs, so a
  `notFound()` inside the page could not change the status. The authorization for `/admin`,
  `/approvals` and a request page now runs in a layout outside that section's loading boundary;
  the open pages keep their skeletons through the `(home)` and `leave/(list)` route groups.
- **The acceptance suite runs against the production image.** `pnpm test:acceptance` starts the
  image with a throwaway PostgreSQL seeded with the acceptance profile and runs gates A, B, C, E
  and F in Playwright (`playwright.acceptance.config.ts`, one worker, file order, saved sign-in
  per persona) and gates D and F (email) in the Vitest `acceptance` project. Gate A posts every
  Server Action directly, using the action ids from the image's server-reference manifest.
- **Timings and the report are scripts.** `pnpm acceptance:timings` measures through Playwright
  against the container (warm runs, then cold runs after a container restart) and writes
  `test-results/timings.json`; `pnpm acceptance:report` renders `docs/ACCEPTANCE-REPORT.md` from
  the result files. CI runs the suite in `production`; the non-required `nightly-restore-drill`
  job runs the export-restore-verify drill, the timings and the report every night.

## Consequences

- `archiver` (runtime) and `yauzl` (scripts) are new dependencies. `pnpm audit --prod` reports
  two moderate advisories through `archiver`'s `glob` helper, which the export does not call.
- Each export file is built in memory before it is added to the ZIP, which is fine for tens of
  megabytes; a cursor and a hashing stream would be needed for much larger companies.
- A request page reads its request twice (layout and page).
- Restored people must accept a new invitation before they can sign in, and HR must set the
  fallback approver again.
