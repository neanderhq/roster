# Verification coverage

| Layer | Command | Where | Runs in CI |
| --- | --- | --- | --- |
| Unit and policy | `pnpm test` | `tests/unit`, `tests/*.test.mjs`, `tests/test_*.py` | `app`, `policy` |
| Database | `pnpm test:db` | `tests/db` (one throwaway database per file) | `app` |
| Browser (E2E) | `pnpm test:e2e` | `tests/e2e` against the production image | `production` |
| Acceptance (gates A–F) | `pnpm test:acceptance` | `tests/acceptance` against the image with the 100-person company | `production` |
| Restore drill | `pnpm data:export` → `data:restore` → `data:verify` | `nightly-restore-drill` job | nightly |
| Timings | `pnpm acceptance:timings`, then `pnpm acceptance:report` | `scripts/measure-timings.ts` → `docs/ACCEPTANCE-REPORT.md` | nightly |
| Container | `python3 scripts/test_entrypoint.py`, `pnpm test:production` | the built image | `production` |

| Check | What it establishes |
| --- | --- |
| TypeScript and ESLint | Framework code/type/style checks |
| Health unit test | Public JSON health contract without credentials |
| Repository operator tests | Private creation payload; required checks/reviews; publication rejection for changed SHA, absent acceptance or a newer failed CI attempt |
| Production image test | Real Docker build, non-root entrypoint literal values, HTTP health/404/static assets, rendered shell, container restart and390px overflow smoke |
| UI gallery E2E (`pnpm test:e2e`) | Against the built image: `/dev/ui` has zero axe violations, no horizontal overflow at 390 px, every control reachable by Tab with a visible focus ring; `/dev/ui` returns 404 without `ENABLE_DEV_UI` |
| Synthetic company tests | The generator is byte-identical to the committed snapshot and has the exact counts, a loop-free hierarchy and the personas; seeding twice leaves identical rows; the clock honours test and E2E overrides and refuses a frozen clock for non-local origins |
| Auth tests (`pnpm test:db`, `tests/db/auth`) | Sign-in succeeds and fails with one generic error; the 6th attempt in a minute gets 429; public sign-up is refused; an expired, signed-out, banned or deactivated session gives no viewer; an invitation is single-use, expires after 7 days, can be revoked and is throttled after 10 attempts in 15 minutes; an invited person cannot sign in before accepting; bootstrap refuses when an HR admin exists and prints one link without email; a reset invalidates every earlier session, tokens are single-use and expire after an hour, unknown and deactivated addresses look identical and send nothing, the 4th request in an hour gets 429; changing a password keeps only the current session |
| Auth E2E (`pnpm test:e2e`) | Against the image with a throwaway PostgreSQL: sign in as a seeded person, session survives a reload, sign-out, `/` redirects without a cookie, security headers and CSP nonce, forgot password through reset to a new sign-in |
| Authorization tests (`pnpm test`, `tests/unit/authz-*.test.ts`) | A generated table of capability × role × relationship checks every policy; every exported Server Action and route handler under `features/**/actions.ts`, `app/**/actions.ts` and `app/**/route.ts` carries a policy tag unless it is on the short, justified allow-list (a temporary fixture inside the test proves an unwrapped export fails); the wrappers return `NOT_FOUND`, field errors, `MAINTENANCE` and mapped domain errors |
| Import tests (`pnpm test`, `tests/unit/imports-*.test.ts`) | CSV parsing accepts comma and semicolon files, strips a BOM, refuses files over 1 MB or with the wrong type, normalises headers, and rejects missing required or unknown columns; validation classifies creates, updates and unchanged rows and reports bad emails, duplicate emails, unknown managers, manager loops and the last-HR-admin case by row number |
| Directory tests (`pnpm test:db`, `tests/db/directory.test.ts`) | Search matches names, emails, titles and departments; filters and pagination work; deactivated people are visible only to HR; profile visibility follows the self, manager and HR rules; the leave panel shows balance and recent requests only to the person, their manager and HR; page performance stays within its budget |
| Import database tests (`pnpm test:db`, `tests/db/imports.test.ts`) | The clean 100-row fixture previews 100 creates and applies 100 invited staff; the update fixture previews 12 updates, 3 creates and 85 unchanged rows while preserving existing ids and writing per-person audits; the error fixture reports each error on the right row and prevents a direct apply; ownership, loop and last-HR-admin guards, invitation sending, re-apply refusal and 30-day cleanup are covered |
| Staff tests (`pnpm test:db`, `tests/db/staff`) | A stale save returns `STALE` with the current values and loses nothing; two- and three-person manager loops, a non-manager as manager, demoting the last HR admin and demoting a manager with reports are refused by database triggers; an email change revokes the invite, issues a new one, clears reset links and sessions and signs in with the new address; audit rows hold only changed fields; departments refuse duplicates and deletion while in use; deactivation needs every direct report reassigned, ends sessions at once, blocks sign-in and reset, reactivation restores sign-in or issues an invite; a start date gives a part-year allowance everywhere it is shown; deactivation closes open leave and keeps leave that began; reminders go out after 3 and then every 7 days, once each; invitations say open, expired or cancelled, and only someone who never joined can be removed |
| App shell and staff E2E (`pnpm test:e2e`) | Seeded `acceptance` profile: each persona sees exactly its navigation items, a skip link and keyboard path work, axe finds no violations and nothing overflows at 390 px on the dashboard, staff list and departments; HR edits Ana's title and manager and sees it in the list; employees and managers get the not-found page for admin pages; HR deactivates Omar while he is signed in elsewhere and his next page load lands on sign-in |
| Date tests (`pnpm test`, `tests/unit/dates`) | The 12 working-day ranges against the 2027 fixture holidays; the leap day 2028-02-29; a holiday on a weekend is not subtracted twice; `today()` rolls to the next day at 21:30 UTC in `Africa/Addis_Ababa`; a property test compares `countWorkingDays` with a day-by-day count for 1,000 random ranges and holiday sets; ESLint rejects `getDay()` and `getUTCDay()` outside `lib/dates` |
| Settings and holidays tests (`pnpm test:db`, `tests/db/leave/settings-holidays.test.ts`) | A duplicate holiday date returns `DUPLICATE`; stale holiday and settings saves return `STALE` with the current values; a fallback approver who is not an HR admin or is deactivated is refused; an invalid time zone is refused; a list with one bad line inserts nothing and names the line; an import recounts and withdraws the requests it covers and emails each person once; every change writes an audit row; non-HR callers are refused |
| Carry-over tests (`pnpm test:db`, `tests/db/leave/carry-over.test.ts`) | The preview changes nothing; everyone is carried over in one step up to the limit; running it again counts nothing twice; a preview that is out of date is refused; opening balances typed in by hand and days already planned stay |
| Entitlement tests (`pnpm test:db`, `tests/db/leave/entitlements.test.ts`) | `lockEntitlement` creates the row once under 10 parallel calls; of two parallel -3 adjustments against 4 available exactly one succeeds and the other gets `NEGATIVE_BALANCE` (removing the `FOR UPDATE` makes this test fail); Ana has 22 available and Ben 19 before any request; adjustments and request events refuse `UPDATE` and `DELETE`; the exclusion constraint rejects an overlapping pending request (`23P01`) and accepts it once the first is withdrawn; the date, leave-year, no-self-decision and idempotency constraints reject bad rows; every adjustment has an audit row with the balance before and after; the balance view counts approved and pending days and the team view has no note columns |
| Import allowance tests (`pnpm test:db`, `tests/db/leave/import-entitlements.test.ts`) | Applying an import sets the current year's allowance and opening balance, creates entitlements for new people, leaves a blank cell unchanged and writes one audit row each; an allowance that would make a balance negative refuses the whole import and changes nothing (no people, no entitlements, batch still in preview) |
| Leave setup E2E (`pnpm test:e2e`) | HR pastes 2027 holidays, sees a bad line named in the preview and the added holidays on the list; the settings form refuses an invalid time zone and saves; HR adds a -1 adjustment with a reason and the balance table and the person's breakdown update; managers get the not-found page for holidays, settings and balances; the three pages pass axe and do not overflow at 390 px |
| Leave engine tests (`pnpm test:db`, `tests/db/leave/submit-edit.test.ts`) | Each validation (invalid dates, past date, two years, weekend, holiday, overlap, balance, no approver) returns its code and writes nothing; 10 parallel 3-day requests against 5 available let exactly one through; a -3 adjustment racing a 3-day submit lets exactly one win; the same idempotency key (sequential or parallel) gives one row and `replay: true`; editing an approved future request returns it to pending at revision 2 (Chen 17 / 3 / 0); HR can record past leave for someone else but not for themselves; the preview reports days and balance without writing |
| Decision tests (`pnpm test:db`, `tests/db/leave/decisions.test.ts`) | Approving twice gives one event and `replay: true`; approve racing withdraw gives exactly one winner and `CONFLICT` for the other; a manager from another team, or deciding their own request, gets `NOT_FOUND`; HR approves for Eli as fallback (16 / 0 / 4); Dana's cancel before the start returns her to 20, after the start only HR can cancel, with a reason; a reject needs a note; a new holiday recounts pending requests, withdraws a 1-day request with the reason in its history and leaves started leave alone; a holiday racing a submit leaves the right count; the approval queue shows only what the viewer may decide, oldest first, with teammates off |
| Kinds and half-day tests (`pnpm test:db`, `tests/db/leave/kinds-half-days.test.ts`) | Sick, unpaid and parental leave never change a balance; the database and the app agree on which kinds use the allowance; a morning and an afternoon can share a day; a part-timer's half sick day leaves the holiday balance alone; changing working days recounts open leave only; what colleagues load, and every email, is free of the kind |
| Notification tests (`pnpm test:db`, `tests/db/leave/notifications.test.ts`, `tests/unit/leave-emails.test.ts`) | Each transition queues exactly one email per right recipient (submit to the manager, decision to the employee, HR cancel to employee and manager, recalculation to approver and employee); a replay queues nothing; the fallback goes to the configured approver or to every other HR admin; no rendered email or outbox payload contains note text; links use the `APP_URL` host; submit then approve sends two emails through `FakeSender` |
| Request history tests (`pnpm test:db`, `tests/db/leave/request-history.test.ts`) | The acceptance seed loads 600 requests in the planned mix (360 approved, 72 pending, 60 rejected, 60 withdrawn, 48 cancelled), `v_balance_summary` equals an independent TypeScript recomputation for all 100 people and both years, the five personas match the plan exactly, no live requests overlap, every request has its history events, no mail is left unsent, row counts equal `tests/fixtures/acceptance-counts.json`, and seeding twice changes nothing |
| Leave screens E2E (`pnpm test:e2e`, `leave-employee.spec.ts`, `approvals.spec.ts`) | With the clock fixed at 2027-02-01: an employee previews, submits with a note, edits, withdraws and sees it under Closed; a weekend-only range cannot be submitted; a manager approves one request and rejects another (a reason is required) and the employee sees the reason; two sessions deciding one request give "Already approved" to the second; HR sees the full queue and team tab; employees get the not-found page for approvals; dashboard, list, form and approvals pass axe and fit at 390 px |
| Leave query tests (`pnpm test:db`, `tests/db/leave/leave-queries.test.ts`) | Tabs split by status and date; a person's request page respects who may view it; the approval queue and team overview carry the right balances; team absences carry no notes |
| Report reconciliation tests (`pnpm test:db`, `tests/db/reports/reports.test.ts`, `tests/unit/csv.test.ts`) | For the whole company in 2027, Engineering pending, and Ana across two years, the screen totals, the CSV's TOTAL row and the sum of its rows agree, and paging through the list gives the same rows and days; the balances CSV equals `v_balance_summary`; a name that starts with `=` is exported as text; managers get only their reports and employees only themselves; a download is audited without row data and the 31st in 10 minutes is refused |
| Calendar privacy tests (`pnpm test:db`, `tests/db/calendar/calendar.test.ts`) | Ana sees Ana, Ben, Dana and Mia and not Omar; Mia also sees her reports; HR sees every active person and can filter by department; a non-HR department filter is ignored; pending, withdrawn and cancelled leave never appear; with `SECRET-NOTE-123` in both note columns, the serialized view for every role has no `note` key and not that text |
| Audit and email admin tests (`pnpm test:db`, `tests/db/admin/audit-email.test.ts`) | Seeded approvals and a balance change appear with their actor, newest first, with only the changed fields; filters and options work; Retry now sends a failed email once even when pressed twice, resets a dead one, refuses one whose payload is gone, and Retry all failed sends each once; recipients are masked; every page and query refuses non-HR |
| HR views E2E (`pnpm test:e2e`, `hr-views.spec.ts`) | The overview totals equal the downloaded file's TOTAL and rows, with the CSV headers (`text/csv`, attachment, `no-store`, BOM); HR records and cancels leave and both appear in the audit log; employees and managers get 404 for the admin pages and for reports that are not theirs; the calendar for Mia, Hugo and Ana shows an approved request and never its `SECRET-NOTE-123`; scopes differ by person; the dashboard shows what needs attention; every new page passes axe and fits at 390 px |

| Business export tests (`pnpm test:db`, `tests/db/restore.test.ts`, `tests/unit/business-export.test.ts`) | The export of the acceptance seed lists every file in the manifest with row counts equal to `SELECT count(*)` and the latest migration hash; `balances_summary.csv` equals `v_balance_summary`; no header looks like a password, token, secret, session or hash, and a seeded session token and password hash appear in no file; no export query names an excluded table; every text value (formula-looking, apostrophes, commas, quotes, line breaks) survives the CSV round trip; employees and managers get 404 and the sixth HR download in an hour gets 429, each download audited |
| Restore tests (`pnpm test:db`, `tests/db/restore.test.ts`) | Export → fresh migrated database → restore → verify gives 0 differences and the five persona balances; 98 people come back invited and 2 deactivated, with no accounts or sessions; restoring into a database with staff, a manifest with one changed byte, a changed file and a different schema version are each refused before anything is written; verify names the exact balance that differs; `--send-invites` sends one invitation per restored active person, HR admins first, without adding differences |
| Maintenance mode (`pnpm test`, `tests/unit/authz-registry.test.ts`) | With `MAINTENANCE_MODE=1` every wrapped Server Action returns `MAINTENANCE` before any other check; pages still render and show a banner |
| Acceptance gates (`pnpm test:acceptance`, `tests/acceptance`) | Against the production image and the 100-person company: A — each persona's navigation and data, every protected page, export and Server Action (posted directly from the build's action manifest) is a 404 for an unrelated employee and another team's manager with nothing changed, no note in any calendar payload, deactivating a signed-in person; B — the clean, update and error imports (preview equals applied, no duplicates, errors apply nothing) and directory search, paging and visibility; C — the calculation cases, the full request lifecycle with balances and history, no self-approval, no leave for the only HR admin; D — parallel submits, approve against withdraw, adjustment against submit, replays, `STALE` conflicts, holiday recalculation; E — report totals against the screen and `v_balance_summary`, business export to restore with 0 differences; F — every email kind through the fake sender, a transport that fails twice, security headers and cookie flags, axe and 390 px on every navigation page per role, a keyboard-only journey |
| Restore drill (nightly) | Migrates and seeds `src`, exports it, restores into an empty `dst` and verifies with 0 differences; the output is the `restore-drill` artifact |
| Timings (nightly, `pnpm acceptance:timings`) | p50 and p95 server response, LCP, size and 390 px overflow for the key pages and downloads, warm and cold, written to `test-results/timings.json` and the acceptance report |

### Phase 5 fixtures and browser checks

The import fixtures live in `tests/fixtures/imports/`. `tests/fixtures/imports/generate.ts`
derives them from the deterministic synthetic-company generator, so they contain no random
data or generated timestamps. The files cover a clean 100-person import, an update copy
with 12 changes and 3 new people, the expected error cases, a missing email column and a
semicolon-delimited file with a BOM.

Run the unit and policy tests with:

```sh
pnpm test
```

Run the database tests against a throwaway PostgreSQL, never the project database:

```sh
TEST_DATABASE_URL='postgresql://roster_owner:testonly@127.0.0.1:55432/roster' pnpm test:db
```

Run the browser tests against the built container image:

```sh
pnpm test:e2e
```

The Phase 5 browser suite checks directory search, filters, pagination, profile privacy and
the 390 px layout. The shell suite also asserts the newly visible directory and import
navigation items for each persona.

Not covered by automation: the Neon point-in-time restore (Path A in `docs/RUNBOOK.md`) is a
manual drill on a disposable branch; real email delivery through Neander-managed SES is a manual check
recorded in the acceptance report's "Live email" table; screen-reader use beyond axe and the
keyboard journey is not tested. All test data is synthetic.

CI uses Linux/amd64 GitHub-hosted runners and read-only repository permissions.
No private publisher, cloud credentials or real email/service accounts are used.
Local container tests prove local behavior; CI validates native Linux/amd64.
Neither proves managed Neon, Cloud Run or the desktop Neander Publish workflow.

## Template-specific regression coverage

`tests/db/template-seed.test.ts` proves 100 staff and request history are created
with a generated password, and a repeat initializer preserves changed names,
roles, deactivation state, company settings and password hashes. The initializer
is transactionally serialized and refuses the public test-fixture password.
`tests/unit/ses-sender.test.ts` verifies managed sender/configuration bindings,
UTF-8 bodies and permanent/retryable SES response handling using isolated unit
fixtures. `tests/unit/outbox-schedule.test.ts` verifies native group/function/role
selection, private callback input, updates and fail-fast provider errors.
`tests/outbox-handler.test.mjs` checks callback destination and token rejection.
Existing DB and acceptance tests retain transactional outbox, authorization,
backoff, retry concurrency and all transactional email template coverage.

`pnpm test:template` exercises the exact image selected by the shared verifier:
production sign-in, seeded directory/calendar, denied unauthenticated jobs,
a settings edit, repeat initialization and container restart. Local fake transport
and actual managed-provider qualification are distinct; see `docs/TEMPLATE.md`.
Runtime builds preserve Node 24.22.3 and Alpine 3.24/musl. Local Apple Silicon
runs are ARM64 evidence; required GitHub production tests run natively on
Linux/amd64. No physical-phone or screen-reader validation is claimed.
