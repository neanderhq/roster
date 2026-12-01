# 0012. Migrations as a deploy step

## Status

Accepted. Supersedes ADR 0002.

## Context

The deployment contract for production rejects a release whose schema changes run at
application startup: "Production schema changes must not run at application startup."
ADR 0002 had the server migrate in `instrumentation.ts` `register()`, which is exactly
that, so a publish of the unchanged code cannot succeed.

The reasons behind ADR 0002 have not disappeared — several instances start at once and
the previous revision keeps serving during a rollout — but they are properties the
migration step has to handle, not reasons to run it from the server process.

## Decision

- **Migrations are applied by an operator, before the rollout that needs them.**
  `pnpm db:migrate` (`scripts/migrate.ts`) is the only way they are applied. The server
  process never migrates; `instrumentation.ts` is gone and `lib/db/migrate.ts` exports
  only `applyMigrations()`, called by the script and by the database tests.
- **The direct owner connection, as before.** The script reads
  `MIGRATION_DATABASE_URL` (direct, owner role), falling back to `DATABASE_URL`.
  `applyMigrations()` still takes a dedicated `pg.Client` holding
  `pg_advisory_lock(727001)`, never the pool, so the session lock is safe behind Neon's
  pooler and two migrators run one at a time. The running app connects as `roster_app`,
  which has DML rights only and cannot run DDL.
- **It fails loudly rather than skipping.** With no database configured the script logs
  "no database configured; set MIGRATION_DATABASE_URL (the direct owner connection) and
  run again" and exits 1. ADR 0002's "skipping migrations" path existed so a no-env
  container could boot; now that the server does not migrate, a silent skip would only
  let a run that applied nothing look like a success. A failed migration logs the
  SQLSTATE and message (never the URL) and exits 1.
- **The locked input is the committed SQL.** `drizzle/` holds the versioned migrations
  (12 `.sql` files and `meta/_journal.json`); `drizzle-kit check` still fails CI on
  drift. Nothing is generated at deploy time.
- **Expand/contract still applies**, because the previous revision keeps serving while
  the migrated schema is already in place.

## Consequences

- A deploy now has a separate step that must not be forgotten. The ordered procedure is
  in `docs/RUNBOOK.md`: migrate, then deploy.
- A release that needs new schema must be migrated first. Deploying it against an
  un-migrated database fails at runtime instead of at boot, so the step belongs in the
  release checklist, not in the application.
- Local development, CI and the container end-to-end run (`scripts/e2e-container.mjs`)
  all run the same `pnpm db:migrate` from the host before seeding; the image itself
  carries no migration path.
- The `roster_app` role must exist before the grants migration is applied; see
  `docs/RUNBOOK.md`.
