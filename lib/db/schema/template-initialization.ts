import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Completion marker for the one-time fictional template initializer. */
export const templateInitialization = pgTable("template_initialization", {
  id: text("id").primaryKey(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
});
