CREATE TABLE "staff_pictures" (
	"staff_id" text PRIMARY KEY NOT NULL,
	"image" "bytea" NOT NULL,
	"version" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_pictures_size" CHECK (octet_length("staff_pictures"."image") <= 153600)
);
--> statement-breakpoint
ALTER TABLE "staff_pictures" ADD CONSTRAINT "staff_pictures_staff_id_staff_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("user_id") ON DELETE cascade ON UPDATE no action;