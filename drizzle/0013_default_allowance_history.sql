ALTER TABLE "company_settings" ADD COLUMN "allowance_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- The company default for one leave year: the entry that ends soonest after it, or the newest default.
CREATE FUNCTION "default_allowance"(history jsonb, latest integer, leave_year integer) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(
    (SELECT (entry->>'days')::integer FROM jsonb_array_elements(history) AS entry
     WHERE leave_year < (entry->>'before')::integer
     ORDER BY (entry->>'before')::integer LIMIT 1),
    latest)
$$;
