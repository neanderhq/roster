import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { departments } from "./departments";

export const staffStatus = pgEnum("staff_status", ["invited", "active", "deactivated"]);

/** One row per person, keyed by the Better Auth user id. The role lives on `user`. */
export const staff = pgTable(
  "staff",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "restrict" }),
    jobTitle: text("job_title"),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "restrict" }),
    managerId: text("manager_id"),
    status: staffStatus("status").notNull().default("invited"),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    deactivationReason: text("deactivation_reason"),
    /** ISO weekdays this person works, in order. "12345" is Monday to Friday. */
    workingWeekdays: text("working_weekdays").notNull().default("12345"),
    /** Their first day at work. A first year is part of a year, and leave starts on this day or later. */
    startDate: date("start_date", { mode: "string" }),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    foreignKey({ columns: [table.managerId], foreignColumns: [table.userId], name: "staff_manager_id_fkey" }).onDelete(
      "restrict",
    ),
    check("staff_manager_not_self", sql`${table.managerId} <> ${table.userId}`),
    check("staff_working_weekdays", sql`${table.workingWeekdays} <> '' AND ${table.workingWeekdays} ~ '^1?2?3?4?5?6?7?$'`),
    index("staff_manager_id_idx").on(table.managerId),
  ],
);
