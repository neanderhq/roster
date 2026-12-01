import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { staff } from "./staff";

/** The token itself is never stored, only its SHA-256 hex. */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.userId, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull(),
    /** Null when the first HR admin is created by the bootstrap script. */
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "restrict" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invitations_token_hash_key").on(table.tokenHash),
    uniqueIndex("invitations_one_open_per_staff")
      .on(table.staffId)
      .where(sql`${table.acceptedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    index("invitations_staff_id_idx").on(table.staffId),
  ],
);
