import Link from "next/link";
import { ChevronRight, TreePalm } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Panel, rowClass, rowLink } from "@/components/app/panel";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { BalanceBreakdown, formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { approvalCount } from "@/features/approvals/queries";
import { loadBalance } from "@/features/balances/queries";
import { leavePageData } from "@/features/leave/page-data";
import { loadAttention } from "@/features/email-admin/queries";
import { loadLeaveSummary, teamAbsences, type TeamAbsence } from "@/features/leave/queries";
import { requireUser } from "@/lib/authz/viewer";
import { monthOf, weekOf } from "@/lib/dates/format";
import { BalanceCards } from "../balance-cards";

export const metadata = { title: "Dashboard" };

const requestLink = (id: string) => `/leave/${id}`;

export default async function Dashboard() {
  const viewer = await requireUser();
  const firstName = viewer.name.split(" ")[0];
  const { today, year } = await leavePageData();
  const week = weekOf(today);
  const month = monthOf(today);
  const approver = viewer.role !== "employee";
  const [balance, summary, absences, waiting, monthAbsences, attention] = await Promise.all([
    loadBalance(viewer.userId, year, today),
    loadLeaveSummary(viewer.userId, today),
    teamAbsences(viewer.userId, week.start, week.end),
    approver ? approvalCount(viewer) : Promise.resolve(0),
    approver ? teamAbsences(viewer.userId, month.start, month.end) : Promise.resolve([]),
    viewer.role === "hr_admin" ? loadAttention(viewer, year) : Promise.resolve(null),
  ]);

  return (
    <>
      <PageHeader
        title={`Hello, ${firstName}`}
        description="Your leave, your team and what needs attention."
        action={
          <Button asChild>
            <Link href="/leave/new" prefetch>Request leave</Link>
          </Button>
        }
      />
      <div className="flex flex-col gap-6">
        <section aria-labelledby="my-leave-heading">
          <h2 id="my-leave-heading" className="sr-only">
            My leave
          </h2>
          {balance ? (
            <BalanceCards
              year={year}
              cards={[
                { id: "available", label: "Available", value: balance.available, detail: `days left in ${year}` },
                { id: "pending", label: "Pending", value: balance.pending, detail: "waiting for approval" },
                { id: "used", label: "Used", value: balance.used, detail: `${balance.usedTaken} taken · ${balance.usedUpcoming} upcoming` },
              ]}
            >
              <BalanceBreakdown balance={balance} />
            </BalanceCards>
          ) : (
            <EmptyState icon={TreePalm} title="No balance yet" description="HR has not set up your allowance." />
          )}
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-6">
            {approver ? (
              <Panel title="Approvals">
                <ul data-panel-list="">
                  <Counted href="/approvals" label="Waiting for you" value={waiting} />
                </ul>
              </Panel>
            ) : null}

            <Panel title="Your next leave">
              <ul data-panel-list="">
                {summary.next ? (
                  <li className={rowClass}>
                    <Link href={requestLink(summary.next.id)} className={`${rowLink} flex-1`}>
                      {formatRange(summary.next.startDate, summary.next.endDate)} {summary.next.startDate.slice(0, 4)}
                    </Link>
                    <span className="text-muted-foreground">{days(summary.next.workingDays)}</span>
                  </li>
                ) : (
                  <Nothing>No upcoming leave</Nothing>
                )}
              </ul>
            </Panel>

            <Panel title="Waiting for approval">
              <ul data-panel-list="">
                {summary.pending.map((row) => (
                  <li key={row.id} className={`${rowClass} flex-wrap`}>
                    <div className="min-w-0 flex-1">
                      <Link href={requestLink(row.id)} className={rowLink}>
                        {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
                      </Link>
                      <p className="text-muted-foreground">
                        {days(row.workingDays)}
                        {row.approver ? ` · ${row.approver}` : ""}
                      </p>
                    </div>
                    <StatusBadge status="pending" />
                  </li>
                ))}
                {summary.pending.length === 0 ? <Nothing>Nothing is waiting for approval.</Nothing> : null}
              </ul>
            </Panel>
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            {attention ? (
              <Panel title="Needs attention">
                <ul data-panel-list="">
                  <Counted href="/admin/staff?status=invited" label="Pending invitations" value={attention.pendingInvites} />
                  <Counted href="/admin/email" label="Failed or dead emails" value={attention.problemEmails} />
                  <Counted href="/admin/balances" label="Negative balances to review" value={attention.negativeBalances} />
                </ul>
              </Panel>
            ) : null}

            <Panel title="Out this week on your team">
              <Absences rows={absences} empty="Nobody on your team is away this week." />
            </Panel>

            {approver ? (
              <Panel title="Your team this month">
                <Absences rows={monthAbsences} empty="Nobody on your team is away this month." />
              </Panel>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}

const days = (count: number) => `${count} working ${count === 1 ? "day" : "days"}`;

function Nothing({ children }: { children: React.ReactNode }) {
  return <li className="text-muted-foreground">{children}</li>;
}

function Counted({ href, label, value }: { href: string; label: string; value: number }) {
  return (
    <li className={rowClass}>
      <Link href={href} className={`${rowLink} flex flex-1 items-center justify-between gap-3`}>
        <span>
          {label}
          <span className="sr-only">: </span>
        </span>
        <span className="flex items-center gap-2">
          <span data-count-badge="">{value}</span>
          <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </span>
      </Link>
    </li>
  );
}

function Absences({ rows, empty }: { rows: TeamAbsence[]; empty: string }) {
  return (
    <ul data-panel-list="">
      {rows.map((absence) => (
        <li key={`${absence.employeeId}-${absence.startDate}`} className={rowClass}>
          <InitialsAvatar id={absence.employeeId} name={absence.name} size="small" />
          <Link href={`/directory/${absence.employeeId}`} className={`${rowLink} min-w-0 flex-1 truncate`}>
            {absence.name}
          </Link>
          <span className="text-muted-foreground">{formatRange(absence.startDate, absence.endDate)}</span>
        </li>
      ))}
      {rows.length === 0 ? <Nothing>{empty}</Nothing> : null}
    </ul>
  );
}
