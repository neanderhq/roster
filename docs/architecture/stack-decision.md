# Stack

Roster is a single Next.js App Router application, written in TypeScript, with
React Server Components for server-rendered private data. Production output is
standalone Linux, as required by Neander Publish on Cloud Run.

Data access uses Drizzle ORM on the existing `pg` driver and one process-wide
connection pool. Drizzle schemas live in `lib/db/schema/`; drizzle-kit writes
reviewable SQL migrations into `drizzle/`. PostgreSQL 17 is the database, locally
through the compose service and in production through Neander-managed Neon.
The first migrations create the required PostgreSQL extensions, the
DML-limited `roster_app` role, and the initial foundation tables.

At startup, `instrumentation.ts` applies migrations with the direct owner
connection and a PostgreSQL advisory lock. The application uses a separate
pooled URL and cannot run DDL. Better Auth is the planned authentication layer;
it is not installed yet. Runtime and package versions stay pinned in
`mise.toml` and the lockfile.
