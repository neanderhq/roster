import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { emailCounts, listProblemEmails, type ProblemEmail } from "@/features/email-admin/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant } from "@/lib/dates/format";
import { RetryAll, RetryNow } from "./retry-buttons";

export const metadata = { title: "Email delivery" };
export const dynamic = "force-dynamic";

const LABELS = { pending: "Pending", sending: "Sending", sent: "Sent", failed: "Failed", dead: "Dead" } as const;

export default async function EmailAdminPage() {
  const viewer = await authorizePage(policies.manageEmailDelivery);
  const { timezone } = await leavePageData();
  const [counts, rows] = await Promise.all([emailCounts(viewer), listProblemEmails(viewer)]);

  const columns: Column<ProblemEmail>[] = [
    { key: "kind", header: "Email", primary: true, cell: (row) => row.kind.replaceAll("_", " ") },
    { key: "recipient", header: "Recipient", cell: (row) => row.recipient },
    {
      key: "status",
      header: "Status",
      cell: (row) => <Badge variant={row.status === "dead" ? "destructive" : "secondary"}>{LABELS[row.status]}</Badge>,
    },
    { key: "attempts", header: "Attempts", cell: (row) => row.attempts },
    { key: "error", header: "Last error", cell: (row) => row.lastError ?? "—" },
    { key: "next", header: "Next attempt", cell: (row) => (row.nextAttemptAt ? formatInstant(row.nextAttemptAt, timezone) : "—") },
    {
      key: "retry",
      header: "Action",
      cell: (row) => (row.retryable ? <RetryNow id={row.id} recipient={row.recipient} /> : <span className="text-sm text-muted-foreground">Payload expired</span>),
    },
  ];

  return (
    <>
      <PageHeader
        title="Email delivery"
        description="Emails wait here until the provider takes them. Failed ones are retried automatically; dead ones need you."
        action={<RetryAll count={rows.filter((row) => row.status === "failed" && row.retryable).length} />}
      />
      <div className="flex flex-col gap-6">
        <dl aria-label="Emails by status" className="flex flex-wrap gap-x-8 gap-y-2 rounded-xl bg-muted/50 p-6 text-sm">
          {(Object.keys(LABELS) as Array<keyof typeof LABELS>).map((status) => (
            <div key={status}>
              <dt className="text-muted-foreground">{LABELS[status]}</dt>
              <dd className="text-lg font-semibold tabular-nums">{counts[status]}</dd>
            </div>
          ))}
        </dl>
        {rows.length === 0 ? (
          <EmptyState title="Nothing needs attention" description="Every email has been sent or is on its way." />
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/admin/email" params={{}} caption="Failed and dead emails" />
        )}
      </div>
    </>
  );
}
