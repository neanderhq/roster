-- Creates the DML-only application role for local development and CI.
-- Run as the database owner, before migrating:
--   psql "$MIGRATION_DATABASE_URL" -v app_password='<local password>' -f scripts/db-create-app-role.sql
-- In Neon an owner creates the role once in the console instead (see docs/RUNBOOK.md).
SELECT format('CREATE ROLE roster_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roster_app')
\gexec
