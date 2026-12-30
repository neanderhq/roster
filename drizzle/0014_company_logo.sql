CREATE TABLE "company_logo" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"image" "bytea" NOT NULL,
	"version" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_logo_id_is_one" CHECK ("company_logo"."id" = 1),
	CONSTRAINT "company_logo_size" CHECK (octet_length("company_logo"."image") <= 614400)
);
