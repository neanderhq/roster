-- Emails are stored lower-case; Better Auth lower-cases on write and this makes the
-- database refuse anything else.
ALTER TABLE "user" ADD CONSTRAINT user_email_lower CHECK (email = lower(email));--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT user_role_valid CHECK (role IN ('employee', 'manager', 'hr_admin'));--> statement-breakpoint
CREATE INDEX user_name_trgm_idx ON "user" USING gin (name gin_trgm_ops);--> statement-breakpoint
CREATE INDEX user_email_trgm_idx ON "user" USING gin (email gin_trgm_ops);--> statement-breakpoint
CREATE INDEX staff_job_title_trgm_idx ON staff USING gin (job_title gin_trgm_ops);--> statement-breakpoint
ALTER TABLE company_settings
  ADD CONSTRAINT company_settings_fallback_approver_fkey
  FOREIGN KEY (fallback_approver_id) REFERENCES staff (user_id) ON DELETE RESTRICT;--> statement-breakpoint
-- Default privileges from 0003 already cover new tables when roster_app exists; this
-- grants explicitly in case the role was created later.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roster_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "user", session, account, verification, rate_limit, staff, invitations TO roster_app;
  END IF;
END
$$;
