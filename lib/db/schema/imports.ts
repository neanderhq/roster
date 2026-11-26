import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { staff } from "./staff";

export const importStatus = pgEnum("import_status", ["previewed", "applied", "cancelled"]);
export const importRowAction = pgEnum("import_row_action", ["create", "update", "unchanged", "error"]);

/** One uploaded file. The preview rows are the exact rows that would be applied. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    filename: text("filename").notNull(),
    status: importStatus("status").notNull().default("previewed"),
    counts: jsonb("counts").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    appliedAt: timestamp("applied_at", { withTimezone: true, mode: "string" }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    uniqueIndex("import_batches_one_previewed_per_uploader_idx")
      .on(table.uploadedBy)
      .where(sql`${table.status} = 'previewed'`),
  ],
);

export const importRows = pgTable(
  "import_rows",
  {
    batchId: uuid("batch_id")
      .notNull()
      .references(() => importBatches.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    raw: jsonb("raw").notNull(),
    action: importRowAction("action").notNull(),
    errors: jsonb("errors"),
    targetStaffId: text("target_staff_id").references(() => staff.userId, { onDelete: "set null" }),
  },
  (table) => [
    primaryKey({ columns: [table.batchId, table.rowNumber], name: "import_rows_batch_row_pkey" }),
    index("import_rows_batch_id_idx").on(table.batchId),
    check("import_rows_row_number_positive", sql`${table.rowNumber} > 0`),
  ],
);
