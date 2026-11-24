-- The single settings row. company_name, timezone and the allowance use column defaults.
INSERT INTO company_settings (id) VALUES (1) ON CONFLICT DO NOTHING;--> statement-breakpoint
-- roster_app is created by scripts/db-create-app-role.sql (locally and in CI) or by an
-- owner in the Neon console. Without the role these grants are skipped, so a plain
-- database can still be migrated; docs/RUNBOOK.md explains the order for production.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roster_app') THEN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO roster_app', current_database());
    GRANT USAGE ON SCHEMA public TO roster_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO roster_app;
    REVOKE UPDATE, DELETE ON audit_log FROM roster_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO roster_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO roster_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO roster_app;
  END IF;
END
$$;
