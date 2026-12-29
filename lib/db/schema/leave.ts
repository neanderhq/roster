import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { LEAVE_KINDS } from "../../leave-kinds";
import { user } from "./auth";
import { staff } from "./staff";

export const leaveStatus = pgEnum("leave_status", ["pending", "approved", "rejected", "withdrawn", "cancelled"]);
export const leaveKind = pgEnum("leave_kind", LEAVE_KINDS);

/** Days are whole or half. Halves are exact in a double, and the driver returns it as a number. */
const days = (name: string) => doublePrecision(name);
/** What a request covers, copied into each history row. */
const covers = () => ({
  kind: leaveKind("kind").notNull().default("annual"),
  startDate: date("start_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }).notNull(),
  startsAtNoon: boolean("starts_at_noon").notNull().default(false),
  endsAtNoon: boolean("ends_at_noon").notNull().default(false),
  workingDays: days("working_days"),
});

/**
 * One row per person and leave year. Every write that changes a balance locks this row
 * (`lockEntitlement`) first, so balances are computed and checked one writer at a time.
 */
export const leaveEntitlements = pgTable(
  "leave_entitlements",
  {
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.userId, { onDelete: "restrict" }),
    year: integer("year").notNull(),
    annualAllowance: days("annual_allowance").notNull(),
    openingBalance: days("opening_balance").notNull().default(0),
    /** The part of the opening balance that carrying over set. Null when nothing was carried over, or HR typed the opening balance in. */
    carriedOver: days("carried_over"),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.staffId, table.year], name: "leave_entitlements_pkey" }),
    check("leave_entitlements_allowance_range", sql`${table.annualAllowance} BETWEEN 0 AND 366`),
    check("leave_entitlements_opening_range", sql`${table.openingBalance} BETWEEN -366 AND 366`),
    check("leave_entitlements_half_days", sql`${table.annualAllowance} * 2 = floor(${table.annualAllowance} * 2) AND ${table.openingBalance} * 2 = floor(${table.openingBalance} * 2)`),
    check("leave_entitlements_carried_over", sql`${table.carriedOver} BETWEEN 0 AND 366 AND ${table.carriedOver} * 2 = floor(${table.carriedOver} * 2)`),
    check("leave_entitlements_year_range", sql`${table.year} BETWEEN 2000 AND 2100`),
  ],
);

/** Append-only (trigger, and no UPDATE/DELETE for roster_app): corrections are new rows. */
export const balanceAdjustments = pgTable(
  "balance_adjustments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    staffId: text("staff_id").notNull(),
    year: integer("year").notNull(),
    deltaDays: days("delta_days").notNull(),
    reason: text("reason").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.staffId, table.year],
      foreignColumns: [leaveEntitlements.staffId, leaveEntitlements.year],
      name: "balance_adjustments_entitlement_fkey",
    }).onDelete("restrict"),
    check("balance_adjustments_delta_nonzero", sql`${table.deltaDays} <> 0`),
    check("balance_adjustments_half_days", sql`${table.deltaDays} * 2 = floor(${table.deltaDays} * 2)`),
    check("balance_adjustments_reason_length", sql`char_length(${table.reason}) BETWEEN 3 AND 500`),
    index("balance_adjustments_staff_year_idx").on(table.staffId, table.year),
  ],
);

export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: text("employee_id")
      .notNull()
      .references(() => staff.userId, { onDelete: "restrict" }),
    leaveYear: integer("leave_year").notNull(),
    ...covers(),
    note: text("note"),
    status: leaveStatus("status").notNull().default("pending"),
    revision: integer("revision").notNull().default(1),
    recordedBy: text("recorded_by").references(() => user.id, { onDelete: "restrict" }),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "restrict" }),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "string" }),
    decisionNote: text("decision_note"),
    idempotencyKey: uuid("idempotency_key").notNull(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    check("leave_requests_dates_ordered", sql`${table.endDate} >= ${table.startDate}`),
    check(
      "leave_requests_one_leave_year",
      sql`extract(year from ${table.startDate}) = ${table.leaveYear} AND extract(year from ${table.endDate}) = ${table.leaveYear}`,
    ),
    check("leave_requests_working_days_positive", sql`${table.workingDays} > 0`),
    check("leave_requests_half_days", sql`${table.workingDays} * 2 = floor(${table.workingDays} * 2)`),
    check("leave_requests_some_time", sql`NOT (${table.startDate} = ${table.endDate} AND ${table.startsAtNoon} AND ${table.endsAtNoon})`),
    check("leave_requests_no_self_decision", sql`${table.decidedBy} IS NULL OR ${table.decidedBy} <> ${table.employeeId}`),
    check("leave_requests_note_length", sql`char_length(${table.note}) <= 1000`),
    check("leave_requests_decision_note_length", sql`char_length(${table.decisionNote}) <= 500`),
    unique("leave_requests_idempotency_key").on(table.employeeId, table.idempotencyKey),
    index("leave_requests_status_employee_idx").on(table.status, table.employeeId),
    index("leave_requests_dates_idx").on(table.startDate, table.endDate),
  ],
);

/** Append-only history of every status change of a request. */
export const leaveRequestEvents = pgTable(
  "leave_request_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => leaveRequests.id, { onDelete: "restrict" }),
    revision: integer("revision").notNull(),
    fromStatus: leaveStatus("from_status"),
    toStatus: leaveStatus("to_status").notNull(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "restrict" }),
    ...covers(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    // One history row per real status change at a revision. Rows that keep the status
    // (a holiday recalculation) are not constrained, so they can repeat.
    uniqueIndex("leave_request_events_transition_key")
      .on(table.requestId, table.revision, table.toStatus)
      .where(sql`${table.fromStatus} IS DISTINCT FROM ${table.toStatus}`),
    index("leave_request_events_request_idx").on(table.requestId),
  ],
);
