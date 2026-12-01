import "server-only";
import { buildReport, isReportName, recordExport } from "@/features/reports/export";
import { leavePageData } from "@/features/leave/page-data";
import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";
import { csvStream } from "@/lib/csv";

export const dynamic = "force-dynamic";

const reportOf = (request: Request): string => decodeURIComponent(new URL(request.url).pathname.split("/").filter(Boolean).pop() ?? "");

/**
 * CSV reports. Each report has its own policy (see `downloadReport`); an unknown name or a
 * viewer who may not have it gets a bare 404. Downloads are counted (30 per 10 minutes) and
 * audited with the report's parameters, never its rows.
 */
export const GET = authorizedRoute(
  policies.downloadReport,
  async (viewer, request) => {
    const name = reportOf(request);
    if (!isReportName(name)) return new Response(null, { status: 404 });
    const url = new URL(request.url);
    const get = (key: string) => url.searchParams.getAll(key);
    const { today } = await leavePageData();
    const report = await buildReport(viewer, name, get, today);
    if (!(await recordExport(viewer, name, report.parameters))) {
      return Response.json({ error: "Too many downloads. Try again in a few minutes." }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": "600" } });
    }
    return new Response(csvStream(report.header, report.rows, report.footer), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="roster-${name}-${today.replaceAll("-", "")}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  },
  { context: (_viewer, request) => reportOf(request) },
);
