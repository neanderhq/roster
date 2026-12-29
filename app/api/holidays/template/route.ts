import { loadSettings } from "@/features/settings/queries";
import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";
import { csvStream } from "@/lib/csv";
import { today } from "@/lib/dates/today";

export const GET = authorizedRoute(policies.manageLeaveSettings, async () => {
  const year = Number(today((await loadSettings()).timezone).slice(0, 4)) + 1;
  return new Response(csvStream(["date", "name"], [[`${year}-01-01`, "New Year's Day"], [`${year}-12-25`, "Christmas Day"]]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="holidays-template.csv"', "Cache-Control": "no-store" },
  });
});
