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

Migrations are a deliberate step, never part of booting the server:
`pnpm db:migrate` applies them with the direct owner connection
(`MIGRATION_DATABASE_URL`) and a PostgreSQL advisory lock, before the release
that needs the new schema. The application uses a separate pooled URL and
cannot run DDL. Runtime and package versions stay pinned in
`mise.toml` and the lockfile.

The final stack, as released:

| Concern | Choice |
| --- | --- |
| Framework | Next.js 16 App Router, React 19, TypeScript, standalone output |
| Data | PostgreSQL 17 (Neon in production), Drizzle ORM on `pg`, drizzle-kit SQL migrations applied by a deliberate pre-deploy step |
| Authentication | Better Auth (email and password, admin plugin), invitation-only, database sessions |
| Authorization | Pure policies in `lib/authz/policies.ts`, enforced by `authorizedAction`, `authorizedRoute` and `authorizePage` |
| Email | Transactional outbox in PostgreSQL, React Email templates, Resend in production, a fake sender in tests |
| UI | Tailwind CSS 4, Radix primitives (shadcn/ui), Inter |
| Files | Own CSV writer (`lib/csv.ts`); `archiver` writes the business export ZIP, `yauzl` reads it for restore |
| Tests | Vitest (unit, database and acceptance projects), Playwright with axe, fast-check |
| Hosting | Neander Publish to Cloud Run, from `.neander/Dockerfile` |
