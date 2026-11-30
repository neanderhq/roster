-- The business export records the latest applied migration, so roster_app may read the
-- migrator's bookkeeping table (and nothing else in that schema).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roster_app') THEN
    GRANT USAGE ON SCHEMA drizzle TO roster_app;
    GRANT SELECT ON drizzle.__drizzle_migrations TO roster_app;
  END IF;
END
$$;
