# 0001 — Data access with Drizzle ORM

Status: accepted

## Context

Roster's rules (no overspent balance, no overlapping leave, no self-approval) are
enforced by PostgreSQL constraints, row locks and conditional updates. The data layer
has to stay close to SQL, work on the `pg` pool the starter already uses, and make
migrations reviewable.

## Decision

Use Drizzle ORM on the existing `pg` driver. Table definitions live in
`lib/db/schema/`; `drizzle-kit generate` writes SQL migrations into `drizzle/`, and
hand-written SQL (extensions, triggers, grants) is added as custom migrations.
`lib/db/client.ts` owns the single process-wide pool; `db()` wraps it in Drizzle and
`query()` serves the `/api/db` health check.

## Consequences

- Constraints and triggers that Drizzle cannot express live in custom migrations and are
  tested against a real database.
- `drizzle-kit check` runs in CI and fails on migration drift.
- Every business change runs in `withTransaction()` (`lib/db/tx.ts`), which retries
  deadlocks and serialization failures.
