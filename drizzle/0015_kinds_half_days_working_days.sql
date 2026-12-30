-- The views read the columns that change type, so they are rebuilt below.
DROP VIEW "v_balance_summary";--> statement-breakpoint
DROP VIEW "v_team_absences";--> statement-breakpoint
CREATE TYPE "public"."leave_kind" AS ENUM('annual', 'sick', 'unpaid', 'parental');--> statement-breakpoint
ALTER TABLE "balance_adjustments" ALTER COLUMN "delta_days" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "leave_entitlements" ALTER COLUMN "annual_allowance" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "leave_entitlements" ALTER COLUMN "opening_balance" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "leave_request_events" ALTER COLUMN "working_days" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "leave_requests" ALTER COLUMN "working_days" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "working_weekdays" text DEFAULT '12345' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_request_events" ADD COLUMN "kind" "leave_kind" DEFAULT 'annual' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_request_events" ADD COLUMN "starts_at_noon" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_request_events" ADD COLUMN "ends_at_noon" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "kind" "leave_kind" DEFAULT 'annual' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "starts_at_noon" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD COLUMN "ends_at_noon" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_working_weekdays" CHECK ("staff"."working_weekdays" <> '' AND "staff"."working_weekdays" ~ '^1?2?3?4?5?6?7?$');--> statement-breakpoint
ALTER TABLE "balance_adjustments" ADD CONSTRAINT "balance_adjustments_half_days" CHECK ("balance_adjustments"."delta_days" * 2 = floor("balance_adjustments"."delta_days" * 2));--> statement-breakpoint
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_half_days" CHECK ("leave_entitlements"."annual_allowance" * 2 = floor("leave_entitlements"."annual_allowance" * 2) AND "leave_entitlements"."opening_balance" * 2 = floor("leave_entitlements"."opening_balance" * 2));--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_half_days" CHECK ("leave_requests"."working_days" * 2 = floor("leave_requests"."working_days" * 2));--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_some_time" CHECK (NOT ("leave_requests"."start_date" = "leave_requests"."end_date" AND "leave_requests"."starts_at_noon" AND "leave_requests"."ends_at_noon"));--> statement-breakpoint
-- Which kinds come out of the yearly allowance. lib/leave-kinds.ts has the same rule.
CREATE FUNCTION "uses_allowance"(kind leave_kind) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT kind = 'annual' $$;--> statement-breakpoint
-- The half days a request covers, so a morning and an afternoon of one day do not overlap.
CREATE FUNCTION "leave_span"(first date, last date, starts_at_noon boolean, ends_at_noon boolean) RETURNS int4range
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT int4range((first - DATE '2000-01-01') * 2 + starts_at_noon::int, (last - DATE '2000-01-01') * 2 + 2 - ends_at_noon::int)
$$;--> statement-breakpoint
ALTER TABLE "leave_requests" DROP CONSTRAINT "leave_requests_no_overlap";--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_no_overlap"
  EXCLUDE USING gist ("employee_id" WITH =, leave_span("start_date", "end_date", "starts_at_noon", "ends_at_noon") WITH &&)
  WHERE ("status" IN ('pending', 'approved'));--> statement-breakpoint
-- The single definition of a balance, as before. Only kinds that use the allowance count.
CREATE VIEW "v_balance_summary" AS
SELECT
  e.staff_id,
  e.year,
  e.annual_allowance AS allowance,
  e.opening_balance AS opening,
  COALESCE(a.total, 0) AS adjustments,
  COALESCE(r.used, 0) AS used,
  COALESCE(r.pending, 0) AS pending,
  e.annual_allowance + e.opening_balance + COALESCE(a.total, 0) - COALESCE(r.used, 0) - COALESCE(r.pending, 0) AS available
FROM leave_entitlements e
LEFT JOIN (
  SELECT staff_id, year, sum(delta_days) AS total FROM balance_adjustments GROUP BY staff_id, year
) a ON a.staff_id = e.staff_id AND a.year = e.year
LEFT JOIN (
  SELECT employee_id AS staff_id, leave_year AS year,
         sum(working_days) FILTER (WHERE status = 'approved') AS used,
         sum(working_days) FILTER (WHERE status = 'pending') AS pending
  FROM leave_requests
  WHERE status IN ('approved', 'pending') AND uses_allowance(kind)
  GROUP BY employee_id, leave_year
) r ON r.staff_id = e.staff_id AND r.year = e.year;--> statement-breakpoint
-- What colleagues may see: approved requests only, never a note and never the kind of leave.
CREATE VIEW "v_team_absences" AS
SELECT id, employee_id, start_date, end_date, starts_at_noon, ends_at_noon, working_days
FROM leave_requests
WHERE status = 'approved';--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roster_app') THEN
    GRANT SELECT ON "v_balance_summary", "v_team_absences" TO roster_app;
  END IF;
END
$$;
