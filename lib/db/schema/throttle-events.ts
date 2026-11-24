import { bigint, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const throttleEvents = pgTable(
  "throttle_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("throttle_events_key_idx").on(table.key, table.createdAt)],
);
