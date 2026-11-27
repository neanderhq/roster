import Link from "next/link";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { formatRange } from "@/components/balance-breakdown";
import { buttonVariants } from "@/components/ui/button";
import { approvalCount, approvalQueue, teamOverview, type TeamRow } from "@/features/approvals/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { cn } from "@/lib/utils";
import { param, withParams, type SearchParams } from "@/lib/url";
import { ApprovalCard } from "./approval-card";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewApprovals);
  const params = await searchParams;
  const team = param(params, "tab") === "team";
  const scope = viewer.role === "hr_admin" && param(params, "scope") === "all" ? "all" : "mine";
  const page = parsePage(params);
  const { today, year } = await leavePageData();
  const waiting = await approvalCount(viewer, scope);
  const link = "rounded-md px-3 py-1.5 text-sm font-medium hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground";

  return (
    <>
      <PageHeader
        title="Approvals"
        description={team ? "Your direct reports and their leave." : "Requests waiting for your decision, oldest first."}
        action={
          viewer.role === "hr_admin" && !team ? (
            <Link href={withParams("/approvals", params, { scope: scope === "all" ? null : "all", page: null })} className="text-sm underline underline-offset-4">
              {scope === "all" ? "Show only mine" : "Show all pending"}
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4">
        <nav aria-label="Approvals views" className="flex gap-1">
          <Link href="/approvals" aria-current={team ? undefined : "page"} className={link}>
            Waiting for you ({waiting})
          </Link>
          <Link href="/approvals?tab=team" aria-current={team ? "page" : undefined} className={link}>
            Team
          </Link>
        </nav>
        {team ? <Team viewerId={viewer.userId} rows={await teamOverview(viewer, year, today)} /> : <Queue viewer={viewer} scope={scope} page={page} params={params} />}
      </div>
    </>
  );
}

async function Queue({ viewer, scope, page, params }: { viewer: Awaited<ReturnType<typeof authorizePage>>; scope: "mine" | "all"; page: number; params: SearchParams }) {
  const queue = await approvalQueue(viewer, { page, scope });
  if (queue.rows.length === 0) {
    return <EmptyState title="Nothing waiting for you" description="New requests appear here as soon as they are sent." />;
  }
  return (
    <>
      <ul className="flex flex-col gap-3">
        {queue.rows.map((row) => (
          <ApprovalCard key={row.id} row={row} />
        ))}
      </ul>
      <Pagination path="/approvals" params={params} page={page} total={queue.total} pageSize={queue.pageSize} />
    </>
  );
}

// A file download, not a page.
const TEAM_CSV = "/api/exports/team-requests";

function Team({ rows }: { viewerId: string; rows: TeamRow[] }) {
  if (rows.length === 0) return <EmptyState title="No direct reports" description="People who report to you appear here." />;
  const columns: Column<TeamRow>[] = [
    {
      key: "name",
      header: "Name",
      primary: true,
      cell: (row) => (
        <Link href={`/directory/${row.id}`} className="font-medium underline-offset-4 hover:underline">
          {row.name}
        </Link>
      ),
    },
    { key: "available", header: "Available", cell: (row) => row.available },
    { key: "pending", header: "Pending", cell: (row) => row.pending },
    { key: "next", header: "Next leave", cell: (row) => (row.nextLeave ? `${formatRange(row.nextLeave.startDate, row.nextLeave.endDate)} ${row.nextLeave.startDate.slice(0, 4)}` : "—") },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div>
        <a href={TEAM_CSV} className={cn(buttonVariants({ variant: "outline" }))}>
          Download team CSV
        </a>
      </div>
      <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/approvals" params={{ tab: "team" }} caption="Direct reports" />
    </div>
  );
}
