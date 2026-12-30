import { sql } from "drizzle-orm";
import { check, customType, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** The company's picture, at most one row. Apart from the settings, which every page reads. */
export const companyLogo = pgTable(
  "company_logo",
  {
    id: integer("id").primaryKey().default(1),
    /** Always a PNG of at most 512 by 512 pixels, drawn anew in the browser that chose it. */
    image: bytea("image").notNull(),
    /** The start of the picture's fingerprint. It is part of the address, so a new logo is never served from memory. */
    version: text("version").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [check("company_logo_id_is_one", sql`${table.id} = 1`), check("company_logo_size", sql`octet_length(${table.image}) <= 614400`)],
);
