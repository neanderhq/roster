import { MailCheck } from "lucide-react";
import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { SummaryNumbers } from "@/components/house/summary-numbers";
import { Badge } from "@/components/ui/badge";
import { emailCounts, listProblemEmails, type ProblemEmail } from "@/features/email-admin/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant } from "@/lib/dates/format";
import { RetryAll, RetryNow } from "./retry-buttons";

export const metadata = { title: "Email delivery" };
export const dynamic = "force-dynamic";

const LABELS = { pending: "Pending", sending: "Sending", sent: "Sent", failed: "Failed", dead: "Not delivered" } as const;

export default async function EmailAdminPage() {
  const viewer = await authorizePage(policies.manageEmailDelivery);
  const { timezone } = await leavePageData();
  const [counts, rows] = await Promise.all([emailCounts(viewer), listProblemEmails(viewer)]);

  const columns: Column<ProblemEmail>[] = [
    { key: "kind", header: "Email", primary: true, cell: (row) => <span className="block first-letter:uppercase">{row.kind.replaceAll("_", " ")}</span> },
    { key: "recipient", header: "Recipient", cell: (row) => row.recipient },
    {
      key: "status",
      header: "Status",
      cell: (row) => <Badge tone={row.status === "dead" ? "critical" : "warning"}>{LABELS[row.status]}</Badge>,
    },
    { key: "attempts", numeric: true, header: "Attempts", cell: (row) => row.attempts },
    { key: "error", header: "Last error", cell: (row) => <span className="block max-w-72 min-w-40 whitespace-normal">{row.lastError ?? "—"}</span> },
    { key: "next", header: "Next attempt", cell: (row) => (row.nextAttemptAt ? formatInstant(row.nextAttemptAt, timezone) : "—") },
    {
      key: "retry",
      header: "Action",
      cell: (row) => (row.retryable ? <RetryNow id={row.id} recipient={row.recipient} /> : <span className="text-sm text-muted-foreground">Too old to send again</span>),
    },
  ];

  return (
    <>
      <PageHeader
        title="Email delivery"
        description="Emails that fail are tried again automatically. The ones not delivered need you."
        action={<RetryAll count={rows.filter((row) => row.status === "failed" && row.retryable).length} />}
      />
      <div className="flex flex-col gap-4">
        <SummaryNumbers label="Emails by status" items={(Object.keys(LABELS) as Array<keyof typeof LABELS>).map((status) => ({ label: LABELS[status], value: counts[status], attention: status === "failed" ? "warning" : status === "dead" ? "critical" : undefined }))} />
        {rows.length === 0 ? (
          <EmptyState icon={MailCheck} title="Nothing needs attention" description="Every email has been sent or is on its way." />
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/admin/email" params={{}} caption="Failed and undelivered emails" />
        )}
      </div>
    </>
  );
}
