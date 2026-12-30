import Link from "next/link";
import { CircleCheck, Users } from "lucide-react";
import { PersonAvatar } from "@/components/app/person-avatar";
import { DataTable, parsePage, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Results } from "@/components/app/view";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Segments } from "@/components/app/segments";
import { PanelEnter } from "@/components/house/motion";
import { formatRange } from "@/components/balance-breakdown";
import { Button } from "@/components/ui/button";
import { approvalCount, approvalQueue, teamOverview, type TeamRow } from "@/features/approvals/queries";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { param, withParams, type SearchParams } from "@/lib/url";
import { ApprovalCard } from "./approval-card";

// A file download, not a page.
const TEAM_CSV = "/api/exports/team-requests";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await authorizePage(policies.viewApprovals);
  const params = await searchParams;
  const team = param(params, "tab") === "team";
  const scope = viewer.role === "hr_admin" && param(params, "scope") === "all" ? "all" : "mine";
  const page = parsePage(params);
  const { today, year } = await leavePageData();
  const waiting = await approvalCount(viewer, scope);

  return (
    <>
      <PageHeader
        title="Approvals"
        description={team ? "Your direct reports and their leave." : "Requests waiting for your decision, oldest first."}
        action={
          viewer.role === "hr_admin" && !team ? (
            <Button asChild variant="outline">
              <Link href={withParams("/approvals", params, { scope: scope === "all" ? null : "all", page: null })}>{scope === "all" ? "Show only mine" : "Show all pending"}</Link>
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segments
            label="Approvals views"
            items={[
              { href: "/approvals", label: scope === "all" ? "All pending" : "Waiting for you", count: waiting, current: !team },
              { href: "/approvals?tab=team", label: "Team", current: team },
            ]}
          />
          {team ? (
            <Button asChild variant="outline">
              <a href={TEAM_CSV}>Download team CSV</a>
            </Button>
          ) : null}
        </div>
        <Results>
          <PanelEnter order={team ? 1 : 0}>
            {team ? <Team viewerId={viewer.userId} rows={await teamOverview(viewer, year, today)} /> : <Queue viewer={viewer} scope={scope} page={page} params={params} />}
          </PanelEnter>
        </Results>
      </div>
    </>
  );
}

async function Queue({ viewer, scope, page, params }: { viewer: Awaited<ReturnType<typeof authorizePage>>; scope: "mine" | "all"; page: number; params: SearchParams }) {
  const queue = await approvalQueue(viewer, { page, scope });
  if (queue.rows.length === 0) {
    return <EmptyState icon={CircleCheck} title="Nothing waiting for you" description="New requests appear here as soon as they are sent." />;
  }
  return (
    <>
      <ul data-panel="">
        {queue.rows.map((row) => (
          <ApprovalCard key={row.id} row={row} />
        ))}
      </ul>
      <Pagination path="/approvals" params={params} page={page} total={queue.total} pageSize={queue.pageSize} />
    </>
  );
}

function Team({ rows }: { viewerId: string; rows: TeamRow[] }) {
  if (rows.length === 0) return <EmptyState icon={Users} title="No direct reports" description="People who report to you appear here." />;
  const columns: Column<TeamRow>[] = [
    {
      key: "name",
      header: "Name",
      primary: true,
      cell: (row) => (
        <span className="flex items-center gap-3">
          <PersonAvatar id={row.id} name={row.name} size="small" />
          <Link prefetch={false} scroll={false} href={`/directory/${row.id}`} className="font-medium underline-offset-4 hover:underline">
            {row.name}
          </Link>
        </span>
      ),
    },
    { key: "available", numeric: true, header: "Available", cell: (row) => row.available },
    { key: "pending", numeric: true, header: "Pending", cell: (row) => row.pending },
    { key: "next", header: "Next leave", cell: (row) => (row.nextLeave ? `${formatRange(row.nextLeave.startDate, row.nextLeave.endDate)} ${row.nextLeave.startDate.slice(0, 4)}` : "—") },
  ];
  return (
    <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} path="/approvals" params={{ tab: "team" }} caption="Direct reports" />
  );
}
