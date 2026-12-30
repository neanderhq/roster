# Roster runbook

Operating notes for Roster. The recovery procedure is under [Recovery](#recovery).

## Database roles

Roster uses two PostgreSQL roles:

| Role | Used by | Rights |
| --- | --- | --- |
| Owner (for example `roster_owner`) | Migrations, restore tools | DDL and everything else |
| `roster_app` | The running app (`DATABASE_URL`) | `SELECT`, `INSERT`, `UPDATE`, `DELETE` on application tables; no DDL; no `UPDATE` or `DELETE` on `audit_log` |

The grants are applied by migration `0003_app_role_grants` **if `roster_app` already
exists** when it runs, and future tables inherit them through default privileges.

### Local and CI

```sh
psql "$MIGRATION_DATABASE_URL" -v app_password='<local app password>' -f scripts/db-create-app-role.sql
pnpm db:migrate
```

### Neander-managed production

Normal Neander Publish provisions PostgreSQL, binds `DATABASE_URL` and applies the
versioned migrations through the `nextjs-drizzle` deployment profile. No separate
Neon account or manual database deployment is needed. See
[Publishing in Neander](../README.md#publishing-in-neander) for checks and failure
diagnosis. The manual role/connection procedure below is for an explicitly
self-managed database, not a prerequisite for this managed publishing workflow.

### Self-managed PostgreSQL (advanced)

1. An owner creates the role once in the Neon console, before the first deploy that
   includes migration `0003`: `CREATE ROLE roster_app LOGIN PASSWORD '…';`
2. Put the pooled `roster_app` connection string in `DATABASE_URL` and the direct owner
   connection string in `MIGRATION_DATABASE_URL` in the Neander environment secret.
3. Apply pending migrations from a machine with the owner connection string, **before**
   deploying: `MIGRATION_DATABASE_URL=<direct owner URL> pnpm db:migrate`. The server
   does not migrate at start (see `docs/adr/0012-migrations-as-a-deploy-step.md`), and
   the command fails with exit code 1 instead of skipping when no database is
   configured, so a run that applied nothing cannot look like a success.
4. Deploy. A release that needs new schema must be migrated first.

If the role is created after migration `0003` has run, re-run the grants by hand as the
owner (the statements are in `drizzle/0003_app_role_grants.sql`).

## Email

Messages are transactionally queued in `email_outbox` and drained after the
business change commits. Ordinary runtimes use Neander-managed native SES;
`console` and `fake` are isolated development/CI fixtures only. There is no
standalone mail-provider selection or shared API key.

| Managed binding | Purpose |
| --- | --- |
| `AWS_REGION` | Native SES and Scheduler region |
| `AWS_SES_CONFIGURATION_SET`, `NEANDER_EMAIL_FROM` | Assigned sending configuration and sender |
| Native AWS runtime credentials | Default SDK credential chain; never browser state |
| `APP_URL` | Bound application origin used for email links |
| `JOBS_SECRET` | Generated bearer secret for `POST /api/jobs/outbox` |
| `AWS_SCHEDULER_GROUP`, `AWS_SCHEDULER_EXECUTION_ROLE_ARN` | Runtime-scoped private schedule and invocation role |
| `ROSTER_OUTBOX_FUNCTION_ARN` | Bound app-owned handler from `functions/outbox` |

Before the first real HTTPS outbox drain in a process, Roster creates or updates `roster-outbox` within its
assigned schedule group. Every five minutes Scheduler invokes the versioned
handler. Its destination comes only from the bound `ROSTER_APP_URL`; private
schedule input carries the generated `JOBS_SECRET`, and the handler calls the
existing authenticated job endpoint. Neither secret nor arbitrary callback URLs
are committed. The drain surfaces missing managed schedule bindings or provider
errors. The first drain after a restart updates the target and token after rotation. No manual Lambda
or IAM deployment is part of application setup.

Loopback previews cannot receive AWS callbacks and do not register schedules.
Private cloud preview gateways require viewer authorization; an unattended
callback must be qualified against the normally published HTTPS app rather than
claiming that gateway access is available. Fixture tests prove request shape and
authorization behavior, not deployed IAM, recipient delivery or callback reachability.

- Immediate drains are awaited before the app response completes.
- Definitive SES 4xx rejection is permanent; throttling/server/transport errors
  retry with the existing 1/5/30/120/720-minute backoff, then become dead.
- SDK retries are disabled so the application owns attempts. Row locking and
  stable outbox keys prevent ordinary concurrent duplicate drains. Direct SES
  has no idempotency key API: an ambiguous accepted submission or crash before
  saving its ID can be duplicated on retry. A `sent` row means SES accepted the
  submission, not that an inbox received it. This is not exactly-once delivery.
- HR can inspect masked recipients, retry failed mail and investigate dead rows
  at `/admin/email`; discarded payloads cannot be retried.
- `pnpm email:test --to <authorized-test-recipient>` uses the configured transport.
  Never infer real delivery from a fake sender or console output.

## Template initialization

`pnpm template:seed` requires the migrated database and a generated
`DEMO_PASSWORD` of at least 24 characters. It runs in one transaction under a
PostgreSQL advisory lock, initializes only an empty installation, and writes
`template_initialization` on completion. Retries leave every later edit intact.
Failed initialization rolls back. Never run the mutable `dev`/`acceptance` fixture
profiles on a user installation. The template creates no provider resources or
emails and includes only `.test` addresses.

## Accounts

Better Auth owns `user`, `session`, `account`, `verification` and `rate_limit`
(see `docs/adr/0004-auth-better-auth.md`). Sign-up is off.

| Variable | Purpose |
| --- | --- |
| `BETTER_AUTH_SECRET` | At least 32 characters. Required wherever auth runs. Rotating it signs everyone out. |
| `APP_URL` | Base URL and the only trusted origin. |

### First HR admin

1. Deploy with `BETTER_AUTH_SECRET`, `APP_URL`, `DATABASE_URL` and `MIGRATION_DATABASE_URL` set.
2. From a machine with the owner connection string:
   `pnpm admin:bootstrap --email <address> --name "<name>"`.
3. Open the printed link within 7 days and choose a password. The link is shown once and sent by no email.
4. Further people are invited from `/directory` ("Invite person").

The script exits with status 1 when an HR admin already exists. To get someone back in,
use the app (invite again, or the password reset) rather than the script.

### Locking someone out

Setting `user.banned = true` or `staff.status = 'deactivated'` takes effect on the next
request: sessions are read from the database every time, with no cookie cache.


## Staff

HR manages people at `/directory` and departments at `/admin/departments`
(see `docs/adr/0005-access-and-staff.md`).

- **Changing an email** signs the person out everywhere, ends any password-reset link and
  revokes their open invitation (a new one goes to the new address if they have not joined yet).
- **Deactivating** needs a reason and a new manager (or none) for every direct report. It ends
  sessions at once, blocks sign-in and password reset, withdraws waiting requests, cancels approved
  leave that has not started, and keeps all history. Reactivating does not bring leave back; it
  restores sign-in if the person has a password, otherwise it sends a new invitation.
- **Start date:** in the year someone starts they get a part of the allowance (see ADR 0014).
- **Invitations** can expire or be cancelled; the directory says so. "Remove person" deletes someone
  who never joined and on whom nothing hangs.
- If HR sees a warning that the ban could not be applied, the person is still locked out
  (`getViewer()` checks `staff.status`); retry from the person's page.
- The database refuses a loop in reporting lines, a manager who is not a manager or HR
  admin, demoting or deactivating the last active HR admin, demoting someone who still has
  reports, and a fallback approver who is not an active HR admin. These show as plain
  messages; fix the data they name rather than bypassing the rule.
- **Fallback approver:** `/admin/settings` changes it and only offers active HR admins. The
  database refuses to save anyone else. Deactivating or demoting the person who is already
  the fallback approver is still allowed; the settings page shows a warning until HR
  picks someone else.

## Imports

HR uploads a person list at `/directory` ("Import people"):

1. Download the CSV template from `/api/imports/template`.
2. Upload a `.csv` file no larger than 1 MB. A new upload replaces any existing preview.
3. Review the create, update and unchanged tabs, including the update differences.
4. Review the errors tab and download it as CSV if there are any errors.
5. Leave "Send invitations to new people" ticked to invite new people, or untick it to add
   them without sending email.
6. Choose **Apply import**, confirm the action, and read the outcome counts.

New people are created as invited. An import cannot be applied when it contains an error
row, belongs to another HR user, or is no longer in preview (for example it has already
been applied or cancelled). Applied and cancelled uploads are deleted 30 days later.
The `annual_allowance` and `opening_balance` columns are checked with the preview and,
when applied, set that person's allowance and opening balance for the current leave year
(in the company time zone). A blank cell leaves that figure as it is. If a new allowance
would leave someone's balance below zero, the whole import is refused with "Cancel or
adjust leave first" and nothing is changed.

### Import troubleshooting

- **Over 1 MB or wrong file type:** save a smaller `.csv` file and upload again.
- **Missing columns or unknown columns:** use the template; the message names the columns.
- **Duplicate email:** remove or correct the repeated row.
- **Unknown manager:** use the manager's exact email or leave the field empty.
- **Manager loop (`RS001`):** change the reporting lines so nobody manages their own manager.
- **Manager role (`RS002`):** the person named as manager must have the manager or HR admin role.
- **Last HR admin (`RS003`):** keep at least one active HR admin, or promote another first.
- **Has reports (`RS004`):** move the person's direct reports before changing their role.
- **Fallback approver (`RS005`):** keep the fallback approver as an active HR admin.

## Leave setup

HR sets up everything leave needs at `/admin/settings`, `/admin/holidays` and
`/admin/balances` (see `docs/adr/0007-leave-setup.md`).

- **Settings:** company name, time zone (an IANA name from the list), default allowance
  (0-366 days) and the fallback approver. Saves are version-checked.
- **Holidays:** one row per date, up to the end of next year. "Import" takes a CSV file (date and
  name; comma, semicolon or tab) or a pasted list, shows what is new, renamed or wrong and how many
  requests it recounts, and saves all rows or none. It never deletes a holiday.
- **Balances:** one entitlement per person and year, created from the default allowance the
  first time anything needs it. Until then the company default for that year stands in, on
  every page and in every report. A new default counts from this or the next leave year;
  earlier years keep theirs (`company_settings.allowance_history`, `lib/allowance.ts`).
  Changing an allowance or opening balance, or adding an adjustment, is refused with
  "Cancel or adjust leave first" when it would leave the balance below zero.
- **Adjustments cannot be edited or deleted.** To fix a mistake, add an opposite adjustment
  with a reason. The database refuses `UPDATE` and `DELETE` on adjustments and request events.
- **Importing allowances:** the CSV import applies `annual_allowance` and `opening_balance`
  through `setEntitlementIn()` (`features/balances/service.ts`) inside the import transaction,
  without a version check, and writes one `balance.entitlement_changed` audit row per person.

## New year

HR opens Balances, "Carry over days". It moves unused days into the next year, up to the limit in
Settings, after a preview. Run it after the last leave of the old year is decided; running it again
corrects only what changed. See ADR 0016.

## Leave requests

The engine (no screens yet; see `docs/adr/0008-leave-engine.md`) is `features/leave` and
`features/approvals`.

- **Who decides:** the requester's active manager, or any active HR admin. If the manager is
  deactivated, the request goes to HR: the fallback approver from `/admin/settings` if set,
  otherwise every active HR admin except the requester. Nobody can decide their own request. If
  no approver exists the request is refused with `NO_APPROVER`; deactivating the last other HR
  admin has that effect for HR admins' own requests.
- **Error codes people will meet:** `INVALID_DATES`, `PAST_DATE`, `CROSSES_YEAR` (submit one request
  per year), `NO_WORKING_DAYS`, `NO_APPROVER`, `INSUFFICIENT_BALANCE`, `OVERLAP`, `STALE` (reload),
  `CONFLICT` (someone else decided first).
- **Changing leave:** editing approved leave that has not started sends it back to pending at
  the next revision. Approved leave that has started cannot be edited; HR can cancel it with a
  reason. HR can record leave for someone else (already approved, past dates allowed) but not for
  themselves.
- **Kinds, half days and working days:** only annual leave uses the allowance; sick, unpaid and
  parental leave are recorded beside it. HR sets the weekdays someone works in "Edit person"; a
  change recounts leave that is pending or has not started. See ADR 0013.
- **Reminders:** the scheduled `POST /api/jobs/outbox` reminds whoever decides a request after 3 days,
  then every 7 days. The numbers are in `features/leave/reminders.ts`.
- **Withdrawing or cancelling:** whoever decides the person's leave is told by email.
- **Holidays:** adding, moving or removing a holiday recounts pending and not-yet-started approved
  requests that cover the date. A request that ends up with 0 working days is withdrawn and the
  employee and approver are emailed. Started or finished leave is never changed. Removing a
  holiday can leave a balance negative; the balances page shows "Negative balance - review".
- **Email:** every decision queues its email in the same transaction (see Email above); no email
  contains a note. `leave_*` and `request_*` rows in `email_outbox` that are `dead` need a person.
- **Acceptance data:** `pnpm db:seed --profile acceptance` loads the people, balances and about 600
  requests, replaying them through the services (it connects with `MIGRATION_DATABASE_URL`). It does nothing to a database that already has
  requests. Expected row counts are in `tests/fixtures/acceptance-counts.json`.
- **Race tests** pause after the balance is read: set `TEST_PAUSE_AFTER_BALANCE_READ=<ms>` (only
  honoured when `NODE_ENV=test`).

## Leave screens

- **My leave** (`/leave`) lists the person's requests by tab (pending, upcoming approved,
  past, closed) and year. A request's page shows its timeline; edit, withdraw and cancel
  are offered only when the request's state allows them.
- **Approvals** (`/approvals`) is for managers and HR. The menu badge is the number of
  requests waiting for that person. HR can switch to "Show all pending" to cover for an
  absent manager.
- **"This request changed" or "Already approved by ..."** means someone else got there first.
  Reload; nothing was lost and nothing was applied twice.
- **A request cannot be submitted** when the preview shows no working days, a past date, a
  range over two leave years, an overlap, or not enough balance. The message names which.

## HR views and reports

- **Leave overview** (`/admin/leave`): every request, filtered by status, department, person,
  dates (any overlap) and leave year. The bar above the table shows the request count and
  working days by status for the current filter. "Record leave" enters leave for someone
  (past dates allowed); "Cancel" on an approved row needs a reason, which the employee is sent.
- **Calendar** (`/calendar`): approved leave only, never a reason. Everyone sees their own
  team; HR sees the company and can filter by department.
- **Exports** (`/admin/exports`): CSV for requests and balances. Every file ends with a TOTAL
  row that matches the screen for the same filter. Managers download their team's requests from
  the Team tab, and anyone can download their own history from My leave. Downloads are limited
  to 30 in 10 minutes per person; the audit log records each one.
- **Audit log** (`/admin/audit`): who changed what, newest first. Open a row to see only the
  fields that changed.
- **Email delivery** (`/admin/email`): counts by status and the emails that failed or were not delivered, with
  masked recipients. "Retry now" sends one again; "Retry all failed" retries every failed one
  that still has its content. "Too old to send again" means the content was already removed and the
  email cannot be sent again; ask the person to repeat the action that caused it.
- **HR dashboard**: pending invitations, failed or dead emails, and negative balances to review.

## Recovery

There are two independent safety nets: Neon point-in-time restore (Path A) recovers the whole
database quickly; the HR business export (Path B) is a portable copy that rebuilds the company
in a fresh installation. Never restore into the live database. Drills always use a disposable one.

### Contacts

| Role | Who |
| --- | --- |
| Incident owner | The HR admin who holds Neander project access |
| Maintainer | The repository maintainer (code, migrations, CI) |

### Business export

- **Download:** `/admin/exports` → "Download full business export" (HR only, 5 per hour per
  person, audited as `export.business_downloaded`). Download one a month and keep it in the
  company's own storage; it contains leave notes, so store it as carefully as the app.
- **From a shell:** `MIGRATION_DATABASE_URL=… pnpm data:export --out roster-export.zip`.
- **Contents:** `manifest.json` (format, schema version = latest migration hash, app version,
  time, who, and a row count and SHA-256 per file), `company_settings.json`, `departments.csv`,
  `staff.csv`, `holidays.csv`, `entitlements.csv`, `balance_adjustments.csv`,
  `leave_requests.csv`, `leave_request_events.csv`, `balances_summary.csv`
  (`v_balance_summary`, every year) and `audit_log.csv`. All files are read in one snapshot.
- **Never included:** `account`, `session`, `verification`, `rate_limit`, `invitations`,
  `email_outbox`, `import_batches`, `import_rows`, `throttle_events`.

### 1. Decide and pause

- **Bad deploy:** roll back to the previous Cloud Run revision through Neander and stop here.
- **Bad or lost data:** set `MAINTENANCE_MODE=1` in the Neander environment secret and
  redeploy. Every Server Action then returns "Roster is read-only for maintenance" and pages
  show a banner; reading still works.

### 2a. Path A: Neon point-in-time restore

History window configured for the project: **record it here before go-live** (Neon project
settings → restore window; it depends on the Neon plan).

1. In Neon, restore into a **new branch** at the last known-good time inside the window.
2. Take a fresh export of the restored branch (`pnpm data:export` with
   `MIGRATION_DATABASE_URL` pointing at the branch) and compare it with the last good export:
   `pnpm data:verify <last-good-export.zip>` against the branch. Explain every difference
   (changes made between that export and the restore point are expected).
3. Continue at [Verify before reopening](#3-verify-before-reopening).

### 2b. Path B: business export

1. Create an empty database (a new Neon branch or project, or a local one for a drill).
2. `MIGRATION_DATABASE_URL=<empty db> pnpm db:migrate` with the **same release** that made
   the export (the restore refuses a different schema version).
3. `MIGRATION_DATABASE_URL=<empty db> pnpm data:restore roster-export-YYYY-MM-DD.zip`.
   It checks every file's checksum and row count, refuses a database that already has staff,
   prints the target host and database, and asks you to type the database name (or pass
   `--yes`). Everything is inserted in one transaction; a broken rule fails the whole restore.
4. `MIGRATION_DATABASE_URL=<empty db> pnpm data:verify roster-export-YYYY-MM-DD.zip` must
   print `0 differences`.
5. Restored people have no passwords: active and invited staff come back as `invited`,
   deactivated staff keep their dates. Send fresh invitations, HR admins first:
   `pnpm data:restore … --send-invites` (only on an empty target, so normally steps 3 and 5
   are one command). With `EMAIL_TRANSPORT` and the Resend settings of the target environment.
6. The fallback approver is cleared (it must be an active HR admin). Set it again under
   Settings once an HR admin has accepted their invitation.

### 3. Verify before reopening

- `pnpm data:verify` reports **0 differences**.
- Sign in as one employee, one manager and one HR admin; spot-check that each sees only their
  own navigation, and that an unrelated person's request or profile URL gives 404.

### 4. Switch and reopen

1. Update `DATABASE_URL` (pooled, `roster_app`) and `MIGRATION_DATABASE_URL` (direct, owner)
   in the Neander environment secret to the restored database. For a new database, create
   `roster_app` first (see [Database roles](#database-roles)).
2. Deploy, then clear `MAINTENANCE_MODE` and deploy again.
3. Notify the owner.

### 5. Record

| Date | Cause | Path | Source (time or export) | Duration | Verify output |
| --- | --- | --- | --- | --- | --- |
| _none yet_ | | | | | |

A manual Path A drill on a disposable branch is due before go-live and then quarterly; log it
in the table above.

### Nightly drill

The `nightly-restore-drill` job in `.github/workflows/check.yml` runs every night (02:17 UTC)
and on manual dispatch: it migrates and seeds the acceptance company into `src`, exports it,
restores into an empty `dst` and verifies. The verify output is kept as the
`restore-drill` artifact. The job is not a required check.
