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
