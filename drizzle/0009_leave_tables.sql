CREATE TYPE "public"."leave_status" AS ENUM('pending', 'approved', 'rejected', 'withdrawn', 'cancelled');--> statement-breakpoint
CREATE TABLE "balance_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_id" text NOT NULL,
	"year" integer NOT NULL,
	"delta_days" integer NOT NULL,
	"reason" text NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "balance_adjustments_delta_nonzero" CHECK ("balance_adjustments"."delta_days" <> 0),
	CONSTRAINT "balance_adjustments_reason_length" CHECK (char_length("balance_adjustments"."reason") BETWEEN 3 AND 500)
);
--> statement-breakpoint
CREATE TABLE "leave_entitlements" (
	"staff_id" text NOT NULL,
	"year" integer NOT NULL,
	"annual_allowance" integer NOT NULL,
	"opening_balance" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "leave_entitlements_pkey" PRIMARY KEY("staff_id","year"),
	CONSTRAINT "leave_entitlements_allowance_range" CHECK ("leave_entitlements"."annual_allowance" BETWEEN 0 AND 366),
	CONSTRAINT "leave_entitlements_opening_range" CHECK ("leave_entitlements"."opening_balance" BETWEEN -366 AND 366),
	CONSTRAINT "leave_entitlements_year_range" CHECK ("leave_entitlements"."year" BETWEEN 2000 AND 2100)
);
--> statement-breakpoint
CREATE TABLE "leave_request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"from_status" "leave_status",
	"to_status" "leave_status" NOT NULL,
	"actor_id" text,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"working_days" integer,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_request_events_revision_status_key" UNIQUE("request_id","revision","to_status")
);
--> statement-breakpoint
CREATE TABLE "leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" text NOT NULL,
	"leave_year" integer NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"working_days" integer,
	"note" text,
	"status" "leave_status" DEFAULT 'pending' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"recorded_by" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"idempotency_key" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_requests_idempotency_key" UNIQUE("employee_id","idempotency_key"),
	CONSTRAINT "leave_requests_dates_ordered" CHECK ("leave_requests"."end_date" >= "leave_requests"."start_date"),
	CONSTRAINT "leave_requests_one_leave_year" CHECK (extract(year from "leave_requests"."start_date") = "leave_requests"."leave_year" AND extract(year from "leave_requests"."end_date") = "leave_requests"."leave_year"),
	CONSTRAINT "leave_requests_working_days_positive" CHECK ("leave_requests"."working_days" > 0),
	CONSTRAINT "leave_requests_no_self_decision" CHECK ("leave_requests"."decided_by" IS NULL OR "leave_requests"."decided_by" <> "leave_requests"."employee_id"),
	CONSTRAINT "leave_requests_note_length" CHECK (char_length("leave_requests"."note") <= 1000),
	CONSTRAINT "leave_requests_decision_note_length" CHECK (char_length("leave_requests"."decision_note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "balance_adjustments" ADD CONSTRAINT "balance_adjustments_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balance_adjustments" ADD CONSTRAINT "balance_adjustments_entitlement_fkey" FOREIGN KEY ("staff_id","year") REFERENCES "public"."leave_entitlements"("staff_id","year") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_staff_id_staff_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_request_events" ADD CONSTRAINT "leave_request_events_request_id_leave_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."leave_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_request_events" ADD CONSTRAINT "leave_request_events_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_employee_id_staff_user_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."staff"("user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "balance_adjustments_staff_year_idx" ON "balance_adjustments" USING btree ("staff_id","year");--> statement-breakpoint
CREATE INDEX "leave_request_events_request_idx" ON "leave_request_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "leave_requests_status_employee_idx" ON "leave_requests" USING btree ("status","employee_id");--> statement-breakpoint
CREATE INDEX "leave_requests_dates_idx" ON "leave_requests" USING btree ("start_date","end_date");
--> statement-breakpoint
-- One person cannot have two pending or approved requests that overlap (SQLSTATE 23P01).
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_no_overlap"
  EXCLUDE USING gist ("employee_id" WITH =, daterange("start_date", "end_date", '[]') WITH &&)
  WHERE ("status" IN ('pending', 'approved'));--> statement-breakpoint
-- Adjustments and request events are history: they can be added, never changed or removed.
CREATE TRIGGER balance_adjustments_are_append_only
  BEFORE UPDATE OR DELETE ON "balance_adjustments"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
CREATE TRIGGER leave_request_events_are_append_only
  BEFORE UPDATE OR DELETE ON "leave_request_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();--> statement-breakpoint
-- The single definition of a balance, read by every screen, report and export.
-- The split of "used" into taken and upcoming needs today's date, so it is computed in
-- features/balances/queries.ts, not here.
CREATE VIEW "v_balance_summary" AS
SELECT
  e.staff_id,
  e.year,
  e.annual_allowance AS allowance,
  e.opening_balance AS opening,
  COALESCE(a.total, 0)::int AS adjustments,
  COALESCE(r.used, 0)::int AS used,
  COALESCE(r.pending, 0)::int AS pending,
  (e.annual_allowance + e.opening_balance + COALESCE(a.total, 0) - COALESCE(r.used, 0) - COALESCE(r.pending, 0))::int AS available
FROM leave_entitlements e
LEFT JOIN (
  SELECT staff_id, year, sum(delta_days) AS total FROM balance_adjustments GROUP BY staff_id, year
) a ON a.staff_id = e.staff_id AND a.year = e.year
LEFT JOIN (
  SELECT employee_id AS staff_id, leave_year AS year,
         sum(working_days) FILTER (WHERE status = 'approved') AS used,
         sum(working_days) FILTER (WHERE status = 'pending') AS pending
  FROM leave_requests
  WHERE status IN ('approved', 'pending')
  GROUP BY employee_id, leave_year
) r ON r.staff_id = e.staff_id AND r.year = e.year;--> statement-breakpoint
-- What the calendar may see: approved requests only, never a note.
CREATE VIEW "v_team_absences" AS
SELECT employee_id, start_date, end_date, working_days
FROM leave_requests
WHERE status = 'approved';--> statement-breakpoint
-- roster_app can add history but not rewrite it. Default privileges already granted the rest.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roster_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "leave_entitlements", "leave_requests", "balance_adjustments", "leave_request_events", "v_balance_summary", "v_team_absences" TO roster_app;
    REVOKE UPDATE, DELETE ON "balance_adjustments", "leave_request_events" FROM roster_app;
  END IF;
END
$$;
