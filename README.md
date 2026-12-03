# Neander App Starter

Private GitHub template for new Neander projects.
The starting source is a minimal Next.js/React/TypeScript shell and health route.

## Development

Use Node **24.22.3** and pnpm **11.18.0** (`mise.toml`).

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
# Set DATABASE_URL and POSTGRES_PASSWORD in .env.local.
docker compose --env-file .env.local -f .neander/compose.local.yaml up -d postgres
# Create the DML-only application role once (use the password from DATABASE_URL):
psql "$MIGRATION_DATABASE_URL" -v app_password='<local app password>' -f scripts/db-create-app-role.sql
pnpm db:migrate
pnpm dev
```

Open http://localhost:3000. Application source is in `app/`; the display name is in
`project.json`. Set a private local password and a `DATABASE_URL` for the local
`roster` database before starting PostgreSQL. URL-encode any special characters
in the password when putting it in `DATABASE_URL`. Use PostgreSQL's
`postgresql://` connection-string format with user `roster`, host `127.0.0.1`,
port `5432`, and database `roster`. `.env.local` is ignored by Git.
The `/api/db` route runs a parameterized connection check; it returns `503` when
the database is not configured or unavailable. `/api/health` remains an
application liveness check and does not require PostgreSQL. For deployment, provide
`DATABASE_URL` through the existing Neander environment secret.

In production the same `pnpm db:migrate` is the deliberate pre-deploy step: run it with
`MIGRATION_DATABASE_URL` (the direct owner connection) against the target database
**before** deploying the release that needs the new schema. The application no longer
migrates on boot, and the command exits 1 rather than skipping when no database is
configured. See `docs/RUNBOOK.md` and `docs/adr/0012-migrations-as-a-deploy-step.md`.
`MIGRATION_DATABASE_URL` is validated only by migration/admin tools, not web requests.
Those tools fall back to `DATABASE_URL` when the owner URL is missing or empty, but
reject a malformed owner URL rather than silently falling back. The web application
still validates `DATABASE_URL` whenever it reads its runtime settings.

## Synthetic company

`pnpm db:seed --profile dev|acceptance` loads a deterministic synthetic company (100 people,
6 departments, synthetic holidays) into the migrated database. It upserts, so running it
twice changes nothing, and it refuses to run when `NODE_ENV=production`. It only fills
tables that exist: today that is `company_settings` and `departments`. Later phases extend
it for staff, entitlements and requests. `pnpm fixtures:snapshot` rewrites the reviewed
`tests/fixtures/company.snapshot.json` after an intentional generator change.

Once the auth tables exist the loader also upserts a `user`, a `staff` row and a
credential account for every person, and sets Hana as the fallback approver. Deactivated
people are banned and have no way in. **Every seeded account has the test-only password
`Roster-Test-Password-1`.** It is public on purpose and exists only in the `dev` and
`acceptance` profiles; the loader refuses `NODE_ENV=production`.

All emails use the reserved `.test` domain. Test personas:

| Persona | Email | Role and relationship |
| --- | --- | --- |
| Hana | `hana@roster.test` | HR admin, top of the tree |
| Hugo | `hugo@roster.test` | HR admin, reports to Hana |
| Mia | `mia@roster.test` | Manager of Ana, Ben and Dana |
| Chen | `chen@roster.test` | Manager |
| Oscar | `oscar@roster.test` | Manager of another team |
| Max | `max@roster.test` | Deactivated manager; his six reports use the fallback approver |
| Ana, Ben, Dana | `ana@`, `ben@`, `dana@roster.test` | Employees on Mia's team |
| Eli | `eli@roster.test` | Employee reporting to deactivated Max |
| Omar | `omar@roster.test` | Employee on Oscar's team |

## Accounts and sign-in

Sign-up is closed. People get in through an invitation from an HR admin
(`/admin/staff/invite`) and can reset or change their password (`/forgot-password`,
`/account`). Set `BETTER_AUTH_SECRET` (at least 32 characters) and `APP_URL` first; see
`.env.example`.

The first HR admin on a new installation is created with the owner connection:

```sh
pnpm admin:bootstrap --email you@example.com --name "Your Name"
```

It prints the invite link and sends no email. It refuses to run once any HR admin exists.

## Environment

Every variable is listed in `.env.example` and in `.neander/compose.yaml`.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled connection as `roster_app` (DML only) |
| `MIGRATION_DATABASE_URL` | Direct owner connection: migrations, bootstrap, export, restore, verify |
| `TEST_DATABASE_URL` | Owner connection for `pnpm test:db` (creates throwaway databases) |
| `APP_URL` | Canonical origin; every email link is built from it |
| `BETTER_AUTH_SECRET` | Session signing secret, 32+ characters |
| `JOBS_SECRET` | Bearer secret for `POST /api/jobs/outbox` |
| `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM` | `resend`, `console` or `fake`; Resend needs the other two |
| `MAINTENANCE_MODE` | `1` makes every Server Action read-only during recovery |
| `ROSTER_FIXED_NOW`, `ROSTER_ALLOW_FIXED_CLOCK` | Tests only: freeze the clock (refused for non-local origins) |

## Checks

```sh
pnpm verify
pnpm db:check
pnpm test:db          # needs TEST_DATABASE_URL (owner connection)
pnpm audit --prod --audit-level high
pnpm exec playwright install chromium
docker build -f .neander/Dockerfile -t neander-app-starter:ci .
python3 scripts/test_entrypoint.py
pnpm test:production
pnpm test:e2e         # browser journeys against the image and a throwaway PostgreSQL
pnpm test:acceptance  # the 100-person acceptance gates A-F against the image
pnpm acceptance:timings && pnpm acceptance:report   # timings, then docs/ACCEPTANCE-REPORT.md
```

CI runs `policy`, `app` and `production` on pull requests and main pushes, and a
non-required `nightly-restore-drill` every night. See [coverage](docs/testing.md).

## Business export and recovery

```sh
pnpm data:export --out roster-export.zip     # the database at MIGRATION_DATABASE_URL
pnpm data:restore roster-export.zip [--send-invites] [--yes]   # into an empty, migrated database
pnpm data:verify roster-export.zip           # 0 differences, or exit 1
```

HR can also download the export from `/admin/exports`. The full procedure, including
maintenance mode and the Neon point-in-time path, is in [the runbook](docs/RUNBOOK.md#recovery).

## Publishing in Neander

Publish from checked, merged `main`. Neander provisions the production PostgreSQL
database and binds `DATABASE_URL`; no separate Neon or Supabase account is needed.
The `nextjs-drizzle` migration profile applies the versioned Drizzle migrations as a
deployment step. Web startup does not run migrations.

The production recipe declares the public origin and generated authentication/job
secrets. Existing user-provided email settings remain optional configuration; real
email delivery still requires the agreed sender/provider setup. Never paste database
URLs or secrets into a chat, source file or screenshot.

The pre-provider publish checks use synthetic environment values: they verify startup,
the sign-in route and `/api/health`. They cannot prove a live database connection.
After publication, `/api/db` must return HTTP 200 with
`{"status":"ok","database":"connected"}`. A 503 there requires diagnosis of the
managed database binding or migration logs, rather than repeatedly publishing unchanged
source. In the version logs, inspect the first failed check and its container output.

Local PostgreSQL is isolated in `.neander/compose.local.yaml`; it is not a production
service. Advanced self-managed database roles and manual recovery procedures remain
documented in the runbook.

## Deployment and contributions

`.neander/compose.yaml` and `.neander/Dockerfile` define normal Neander Publish.
Work in feature branches and submit PRs. `main` requires the existing CI checks;
human review is optional. If Publish generates new recipe files, land them through
a passing PR and publish the merged revision. Keep branch protection enabled.

This repository remains private. Public release is a maintainer action after
acceptance; see [release procedure](docs/acceptance.md).

## Layout

- `app/`: framework shell, `/api/health`, and PostgreSQL-backed `/api/db`.
- `.github/`: CI, CODEOWNERS and PR checklist.
- `.neander/`: deployment recipe, Dockerfile and entrypoint.
- `scripts/`, `tests/`: verification and repository setup tools.
- `docs/`: technical setup, verification and source provenance.

Third-party packages retain their licenses. The Inter variable font in `app/fonts/` is
licensed under the SIL Open Font License 1.1 (`app/fonts/OFL.txt`). No open-source license is supplied
for this private repository; review licensing before public release. Source
provenance is recorded in [starter-provenance.json](docs/starter-provenance.json).

## Create a private project

From this starter checkout, a maintainer with GitHub access and a configured Git
identity runs:

```sh
python3 scripts/repository.py create \
  --repo neanderhq/your-project \
  --title 'Your Project'
```

The tool creates a private repository, initializes its name/provenance and applies
required CI settings with no required approvals or automatic review assignments. It does not invite collaborators. Verify green CI and
the intended account's Neander repository access before handoff. See
[technical kickoff](docs/kickoff.md). The reusable starter itself stays private.
