import "server-only";
import { Readable } from "node:stream";
import archiver from "archiver";
import { buildBusinessExport } from "@/features/export/build";
import { leavePageData } from "@/features/leave/page-data";
import { recordDownload } from "@/features/reports/export";
import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";
import { pool } from "@/lib/db/client";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const BUSINESS_EXPORT_LIMIT = 5;

/**
 * The full business export (HR only): a ZIP of CSV files plus a checksummed manifest. No
 * passwords, sessions, tokens or outbox rows. Five downloads per HR user per hour, each audited.
 */
export const GET = authorizedRoute(policies.exportBusinessData, async (viewer) => {
  const { today } = await leavePageData();
  const allowed = await recordDownload(viewer, {
    key: "business-export",
    limit: BUSINESS_EXPORT_LIMIT,
    windowMinutes: 60,
    action: "export.business_downloaded",
    entityType: "export",
    entityId: "business",
    after: { date: today },
  });
  if (!allowed) {
    return Response.json(
      { error: "Too many business exports. Try again in an hour." },
      { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": "3600" } },
    );
  }

  const zip = archiver("zip", { zlib: { level: 6 } });
  const client = await pool().connect();
  buildBusinessExport(zip, { client, exportedBy: viewer.userId })
    .then(() => client.release())
    .catch((error: unknown) => {
      client.release(true);
      logger.error("export.business_failed", { reason: error instanceof Error ? error.name : "unknown" });
      zip.abort();
    });

  return new Response(Readable.toWeb(zip) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="roster-export-${today}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
});
