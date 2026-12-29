import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgTable,
  text,
  timestamp, jsonb } from "drizzle-orm/pg-core";
import type { AllowanceHistory } from "../../allowance";

/**
 * Single-row table (`id = 1`). `fallback_approver_id` is a Better Auth user id (text);
 * its foreign key and the "must be an active hr_admin" trigger arrive with the user
 * tables in Phase 3.
 */
export const companySettings = pgTable(
  "company_settings",
  {
    id: integer("id").primaryKey().default(1),
    companyName: text("company_name").notNull().default("Roster"),
    timezone: text("timezone").notNull().default("UTC"),
    defaultAnnualAllowance: integer("default_annual_allowance").notNull().default(20),
    /** Earlier defaults, for the years before each change. See lib/allowance.ts. */
    allowanceHistory: jsonb("allowance_history").$type<AllowanceHistory>().notNull().default([]),
    fallbackApproverId: text("fallback_approver_id"),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("company_settings_id_is_one", sql`${table.id} = 1`),
    check(
      "company_settings_allowance_range",
      sql`${table.defaultAnnualAllowance} BETWEEN 0 AND 366`,
    ),
  ],
);
