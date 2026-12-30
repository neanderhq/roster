import { MailCheck } from "lucide-react";
import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { SectionHeader } from "@/components/app/section-header";
import { SummaryNumbers } from "@/components/house/summary-numbers";
import { Badge } from "@/components/ui/badge";
import { emailCounts, listProblemEmails, type ProblemEmail } from "@/features/email-admin/queries";
import { leavePageData } from "@/features/leave/page-data";
import { emailIsOff } from "@/lib/email/state";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant } from "@/lib/dates/format";
import { RetryAll, RetryNow } from "./retry-buttons";

export const metadata = { title: "Email" };
export const dynamic = "force-dynamic";

const LABELS = { pending: "Pending", sending: "Sending", sent: "Sent", failed: "Failed", dead: "Not delivered" } as const;

export default async function EmailAdminPage() {
  const viewer = await authorizePage(policies.manageEmailDelivery);
  const off = emailIsOff();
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
      cell: (row) => (row.retryable ? <RetryNow id={row.id} recipient={row.recipient} /> : <span className="text-sm text-muted-foreground">Cannot be sent again</span>),
    },
  ];

  return (
    <>
      <SectionHeader
        title="Email"
        description={off ? "This app cannot send email yet." : "Emails that fail are tried again automatically. The ones not delivered need you."}
        action={<RetryAll count={rows.filter((row) => row.status === "failed" && row.retryable).length} />}
      />
      <div className="flex flex-col gap-4">
        {off ? (
          <p role="status" className="rounded-lg bg-status-pending-bg px-4 py-3 text-sm text-status-pending-fg">
            Email is not set up, so nobody gets invitations, messages about leave, reminders or links to reset a password. Emails from this time are not sent later either. You can copy an invitation link or a password link from a person&apos;s page.
          </p>
        ) : null}
        <SummaryNumbers label="Emails by status" items={(Object.keys(LABELS) as Array<keyof typeof LABELS>).map((status) => ({ label: LABELS[status], value: counts[status], attention: status === "failed" ? "warning" : status === "dead" ? "critical" : undefined }))} />
        {rows.length === 0 && off ? null : rows.length === 0 ? (
          <EmptyState icon={MailCheck} title="Nothing needs attention" description="Every email has been sent or is on its way." />
        ) : (
          <DataTable columns={off ? columns.filter((column) => column.key !== "next" && column.key !== "retry") : columns} rows={rows} rowKey={(row) => row.id} path="/admin/email" params={{}} caption="Failed and undelivered emails" />
        )}
      </div>
    </>
  );
}
