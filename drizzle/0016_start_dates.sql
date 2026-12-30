ALTER TABLE "staff" ADD COLUMN "start_date" date;--> statement-breakpoint
-- The allowance in the year someone starts: a twelfth for each month from the month of their first
-- day on, rounded up to a half day. Nothing before that year. lib/allowance.ts has the same rule.
CREATE FUNCTION "part_year_allowance"(days double precision, leave_year integer, start_date date) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN start_date IS NULL OR EXTRACT(year FROM start_date) < leave_year THEN days
    WHEN EXTRACT(year FROM start_date) > leave_year THEN 0
    ELSE ceil(days * (13 - EXTRACT(month FROM start_date)::integer) / 12 * 2) / 2
  END
$$;
