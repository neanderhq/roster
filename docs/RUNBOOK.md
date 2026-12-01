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
4. Further people are invited from `/admin/staff/invite`.

The script exits with status 1 when an HR admin already exists. To get someone back in,
use the app (invite again, or the password reset) rather than the script.

### Locking someone out

Setting `user.banned = true` or `staff.status = 'deactivated'` takes effect on the next
request: sessions are read from the database every time, with no cookie cache.

