import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { importBatches, importRows } from "@/lib/db/schema";
import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";
import { z } from "zod";

export const GET = authorizedRoute(policies.manageStaff, async (viewer, request) => {
  const batchId = new URL(request.url).searchParams.get("batchId");
  if (!batchId || !z.uuid().safeParse(batchId).success) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const batch = batchId
    ? (await db().select({ id: importBatches.id, uploadedBy: importBatches.uploadedBy }).from(importBatches).where(eq(importBatches.id, batchId)).limit(1))[0]
    : undefined;
  if (!batch || batch.uploadedBy !== viewer.userId) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

  const rows = await db()
    .select({ rowNumber: importRows.rowNumber, raw: importRows.raw, errors: importRows.errors })
    .from(importRows)
    .where(eq(importRows.batchId, batch.id))
    .orderBy(asc(importRows.rowNumber));
  const columns = ["email", "full_name", "job_title", "department", "manager_email", "role", "annual_allowance", "opening_balance"];
  const csv = rows
    .map(({ rowNumber, raw, errors }) => {
      const values = (raw ?? {}) as Record<string, unknown>;
      const rowErrors = (errors ?? []) as Array<{ field: string; message: string }>;
      return [
        String(rowNumber),
        ...columns.map((column) => csvValue(String(values[column] ?? ""))),
        csvValue(rowErrors.map((error) => `${error.field}: ${error.message}`).join("; ")),
      ].join(",");
    })
    .join("\n");

  return new Response(`row_number,${columns.join(",")},errors\n${csv}\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="roster-import-errors.csv"',
      "Cache-Control": "no-store",
    },
  });
});

function csvValue(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}
