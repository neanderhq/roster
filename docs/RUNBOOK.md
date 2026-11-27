# Roster runbook

This runbook grows with the project. Recovery procedures are added in Phase 10.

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

### Neon (production)

1. An owner creates the role once in the Neon console, before the first deploy that
   includes migration `0003`: `CREATE ROLE roster_app LOGIN PASSWORD '…';`
2. Put the pooled `roster_app` connection string in `DATABASE_URL` and the direct owner
   connection string in `MIGRATION_DATABASE_URL` in the Neander environment secret.
3. Deploy. The server applies pending migrations at start.

If the role is created after migration `0003` has run, re-run the grants by hand as the
owner (the statements are in `drizzle/0003_app_role_grants.sql`).

## Email

Outbound email goes through the `email_outbox` table (see `docs/adr/0003-email-outbox.md`).

| Variable | Purpose |
| --- | --- |
| `EMAIL_TRANSPORT` | `resend` sends for real, `console` logs a redacted line, `fake` is for tests. Defaults to `console` outside tests. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Required when the transport is `resend`. |
| `APP_URL` | HTTPS origin without a trailing slash. Every link in an email is built from it. |
| `JOBS_SECRET` | At least 32 characters. Bearer token for `POST /api/jobs/outbox`. |

### Sending domain

Before switching production to `EMAIL_TRANSPORT=resend`, verify the sending domain in
Resend: add its SPF, DKIM and DMARC records and wait for Resend to show the domain as
verified. **Status: not yet verified.** Until then production runs with
`EMAIL_TRANSPORT=console`, which sends nothing. Record the verified domain here when done.

### Operating the outbox

- `pnpm email:test --to you@example.com` enqueues and sends a test email with the
  configured transport.
- `pnpm email:preview` opens the template previewer.
- `curl -X POST -H "Authorization: Bearer $JOBS_SECRET" "$APP_URL/api/jobs/outbox"` drains
  due emails and clears old rows. A scheduler may call it every 5 minutes.
- Rows in status `dead` need a person: read `last_error`, fix the cause, and enqueue the
  email again with a new idempotency key.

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
4. Further people are invited from `/admin/staff` ("Invite person").

The script exits with status 1 when an HR admin already exists. To get someone back in,
use the app (invite again, or the password reset) rather than the script.

### Locking someone out

Setting `user.banned = true` or `staff.status = 'deactivated'` takes effect on the next
request: sessions are read from the database every time, with no cookie cache.


## Staff

HR manages people at `/admin/staff` and departments at `/admin/departments`
(see `docs/adr/0005-access-and-staff.md`).

- **Changing an email** signs the person out everywhere, ends any password-reset link and
  revokes their open invitation (a new one goes to the new address if they have not joined yet).
- **Deactivating** needs a reason and a new manager (or none) for every direct report. It ends
  sessions at once, blocks sign-in and password reset, and keeps all history. Reactivating
  restores sign-in if the person has a password, otherwise it sends a new invitation.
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

HR uploads a person list at `/admin/import`:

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
- **Holidays:** one row per date. "Paste list" takes `YYYY-MM-DD Name` lines, shows a
  preview, and adds all lines or none. Removing or moving a holiday will change the working
  days of existing requests once the leave engine is on; today it changes nothing else.
- **Balances:** one entitlement per person and year, created from the default allowance the
  first time anything needs it ("Apply default allowance" creates the missing ones in
  bulk). Changing an allowance or opening balance, or adding an adjustment, is refused with
  "Cancel or adjust leave first" when it would leave the balance below zero.
- **Adjustments cannot be edited or deleted.** To fix a mistake, add an opposite adjustment
  with a reason. The database refuses `UPDATE` and `DELETE` on adjustments and request events.
- **Importing allowances:** the CSV import applies `annual_allowance` and `opening_balance`
  through `setEntitlementIn()` (`features/balances/service.ts`) inside the import transaction,
  without a version check, and writes one `balance.entitlement_changed` audit row per person.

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
- **Email delivery** (`/admin/email`): counts by status and the failed and dead emails with
  masked recipients. "Retry now" sends one again; "Retry all failed" retries every failed one
  that still has its content. "Payload expired" means the content was already removed and the
  email cannot be sent again; ask the person to repeat the action that caused it.
- **HR dashboard**: pending invitations, failed or dead emails, and negative balances to review.
