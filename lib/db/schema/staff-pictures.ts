import { sql } from "drizzle-orm";
import { check, customType, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { staff } from "./staff";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** Profile pictures, apart from the person, whom every page reads. Someone without one has initials. */
export const staffPictures = pgTable(
  "staff_pictures",
  {
    staffId: text("staff_id")
      .primaryKey()
      .references(() => staff.userId, { onDelete: "cascade" }),
    /** Always a JPEG of 256 by 256 pixels that carries nothing but the picture. */
    image: bytea("image").notNull(),
    /** The start of the picture's fingerprint. It is part of the address, so a new picture is never served from memory. */
    version: text("version").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [check("staff_pictures_size", sql`octet_length(${table.image}) <= 153600`)],
);
