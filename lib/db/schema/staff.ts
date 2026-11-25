import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
    version: integer("version").notNull().default(1),
  },
  (table) => [
    foreignKey({ columns: [table.managerId], foreignColumns: [table.userId], name: "staff_manager_id_fkey" }).onDelete(
      "restrict",
    ),
    check("staff_manager_not_self", sql`${table.managerId} <> ${table.userId}`),
    index("staff_manager_id_idx").on(table.managerId),
  ],
);
