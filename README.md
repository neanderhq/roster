# Neander Employee Directory & Leave

Neander Employee Directory & Leave is a staff directory and leave application for one company.
HR administrators manage people, CSV imports, allowances, holidays and recovery;
managers approve their team's requests; employees request leave in full or half
days and see their own balances. Role checks, calendar privacy, append-only history and business-data
export are enforced on the server and database.

This MIT-licensed template targets **Neander and its managed services**. It keeps
its existing Next.js/React design and PostgreSQL/Drizzle schema. Sign-up is closed.

## Start in Neander

The normal template workflow creates an ordinary project from the registered
revision. `.neander/compose.yaml` declares managed PostgreSQL, native SES email,
native scheduling and an app-owned outbox callback function. Neander supplies
the origin, sender, runtime credentials, function ARN and generated secrets;
no standalone provider account or cloud deployment script is required.

Versioned migrations run before startup. Publish in Neander, open the app and
choose **Set up Neander Employee Directory & Leave**. Enter the email you published with and follow the
sign-in link to create the first HR administrator. Sign in to configure leave
rules and invite your staff.

For an explicit fictional development workspace, set a local `DEMO_PASSWORD`
and run `pnpm template:seed` on a disposable database. This adds **Northstar
Studio** and fictional accounts such as `hana@roster.test` (HR),
`mia@roster.test` (manager) and `ana@roster.test` (employee). Reruns preserve
later changes. A new published workspace starts with its verified publisher
and staff invited through the app.

Template preparation and gallery assets do not prove catalog registration or
managed runtime availability. Read [the limits](docs/TEMPLATE.md#qualification-limits)
and the release receipt before treating an integration as qualified.

## Local development and isolated verification

Use Node **24.22.3**, pnpm **11.18.0**, Docker and an isolated PostgreSQL database.
Local containers and fake email are fixtures for development, not an alternate
supported deployment product.

```sh
mise install
pnpm install --frozen-lockfile
cp .env.example .env.local
# Set private local database/auth/job values in the ignored file.
docker compose --env-file .env.local -f .neander/compose.local.yaml up -d postgres
psql "$MIGRATION_DATABASE_URL" -v app_password='<local app password>' -f scripts/db-create-app-role.sql
pnpm db:migrate
pnpm db:seed --profile acceptance
pnpm dev
```

The development and acceptance profiles use the deliberately public test-only
password `Roster-Test-Password-1` and refuse `NODE_ENV=production`. They may upsert
fixture records and must only target disposable databases. The template profile
is separate and never uses that password. Its generated password can be created
locally with `openssl rand -base64 32` and passed in the process environment.

```sh
pnpm verify
pnpm db:check
pnpm test:db                 # TEST_DATABASE_URL: disposable owner connection
pnpm audit --audit-level high
pnpm exec playwright install chromium
docker build -f .neander/Dockerfile -t roster-template:local .
NEANDER_TEMPLATE_IMAGE=roster-template:local pnpm test:production
NEANDER_TEMPLATE_IMAGE=roster-template:local pnpm test:e2e
NEANDER_TEMPLATE_IMAGE=roster-template:local pnpm test:acceptance
```

`pnpm test:template` uses `NEANDER_TEMPLATE_IMAGE` and a disposable `DATABASE_URL`.
It explicitly creates fictional data on an empty test database and exercises sign-in,
populated pages and a settings edit surviving initialization retry and restart.
After `pnpm build`, `pnpm test:publisher` exercises the email-link setup with an
isolated Firebase emulator and an empty loopback PostgreSQL database provided in
`TEST_PUBLISHER_DATABASE_URL` and named `roster_publisher_*`. `--sample` also checks
that an existing sample administrator retains access.
See [test coverage](docs/testing.md) and [the template contract](docs/TEMPLATE.md).
All fixtures are fictional; never point these commands at a customer database.

## Configuration and operation

`.env.example` lists local fixture settings; the versioned Compose contract is
authoritative for managed bindings. `DATABASE_URL` is the application connection;
`MIGRATION_DATABASE_URL` is an optional direct owner connection for explicit
migration/admin tools. A malformed owner URL fails those tools without breaking
normal web validation. `APP_URL` is the bound origin, `BETTER_AUTH_SECRET` signs
sessions, and `JOBS_SECRET` authenticates the outbox job endpoint.

Native SES uses `AWS_REGION`, `AWS_SES_CONFIGURATION_SET` and
`NEANDER_EMAIL_FROM`, with the default AWS runtime credential chain. A private
schedule in `AWS_SCHEDULER_GROUP` targets `ROSTER_OUTBOX_FUNCTION_ARN` using
`AWS_SCHEDULER_EXECUTION_ROLE_ARN`. It invokes the authenticated outbox callback
every five minutes after the first real HTTPS outbox drain registers it. Loopback previews do not
register unreachable schedules. [The runbook](docs/RUNBOOK.md#email) describes
failure/retry semantics and the hosted qualification limits.

`/api/health` checks liveness; `/api/db` must return HTTP 200 and
`{"status":"ok","database":"connected"}` after migration and publication.
Business export and recovery exclude credentials and sessions. Use maintenance
mode for restore; see [the runbook](docs/RUNBOOK.md#recovery).

## Source and contributions

Accepted source: `1743ae383647c6be7f669f5109bc87129cbe7f67` in
[`neanderhq/roster`](https://github.com/neanderhq/roster), originally implemented
by Serdesiyon and adapted for reusable template initialization and native services.
See [source attribution](docs/SOURCE.md), [MIT license](LICENSE) and
[security reporting](SECURITY.md). The bundled Inter font retains its
[SIL Open Font License](app/fonts/OFL.txt); dependencies retain their licenses.

Submit changes through PRs with required CI, security and conversation protections.
Human approvals and automatic CODEOWNERS review requests are not required.
