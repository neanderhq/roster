# 0002 — Migrations at server start

Status: superseded by ADR 0012 (`docs/adr/0012-migrations-as-a-deploy-step.md`)

The decision below is kept as history. The server no longer migrates at start: the
deployment contract forbids schema changes at application startup, and migrations are
now a deliberate `pnpm db:migrate` step run before the rollout that needs them.

## Context

The app runs on Cloud Run with several instances that scale to zero, and the previous
revision keeps serving traffic during a rollout.

## Decision

`instrumentation.ts` `register()` runs Drizzle migrations when the Node.js server
starts (`lib/db/migrate.ts`):

- It connects with `MIGRATION_DATABASE_URL` (direct, owner role), falling back to
  `DATABASE_URL`. With neither set it logs "database not configured; skipping
  migrations" and continues, so the no-env container smoke test still boots.
- It uses a dedicated `pg.Client` holding `pg_advisory_lock(727001)`, never the pool, so
  the session lock is safe behind Neon's pooler. Concurrent starts migrate one at a time.
- If a migration fails it logs the SQLSTATE and message (never the URL) and exits with
  code 1, so Cloud Run keeps the previous revision.
- The running app connects as `roster_app`, which has DML rights only and cannot run DDL.

Migrations follow expand/contract so the old revision keeps working while the new one
starts.

## Consequences

- No separate deploy step to forget.
- `pnpm db:migrate` runs the same code for local development and restores.
- The `roster_app` role must exist before the grants migration is applied; see
  `docs/RUNBOOK.md`.
