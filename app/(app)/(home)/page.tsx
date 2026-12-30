import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { approvalQueue } from "@/features/approvals/queries";
import { loadBalance } from "@/features/balances/queries";
import { loadAttention } from "@/features/email-admin/queries";
import { loadOwnRequests, loadOwnTeam, pendingInvitations } from "@/features/home/queries";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail, loadLeaveSummary, teamAbsences } from "@/features/leave/queries";
import { titleWithRequest } from "@/features/leave/title";
import { requireUser } from "@/lib/authz/viewer";
import { addDays } from "@/lib/dates/iso";
import { weekOf } from "@/lib/dates/format";
import { param, type SearchParams } from "@/lib/url";
import { RequestPeek } from "../leave/[requestId]/request-peek";
import { WaitingRequest } from "./needs-you";
import { count, LeaveBalance, NextHoliday, NextLeave, PendingInvitations, Quiet, SHOWN, WhosAway, Widget, YourLeave, YourRequests, YourTeam } from "./widgets";

export const generateMetadata = titleWithRequest("Dashboard");

/** Everyone sees their leave, who is away and the next holiday. People who approve have that work first. */
export default async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireUser();
  const opened = param(await searchParams, "request");
  const { today, year, timezone, holidays } = await leavePageData();
  const week = weekOf(today);
  const isHr = viewer.role === "hr_admin";
  const [balance, nextYear, summary, thisWeek, nextWeek, requests, team, waiting, invitations, attention, detail] = await Promise.all([
    loadBalance(viewer.userId, year, today),
    today.slice(5, 7) === "12" ? loadBalance(viewer.userId, year + 1, today) : null,
    loadLeaveSummary(viewer.userId, today),
    teamAbsences(viewer.userId, week.start, week.end),
    teamAbsences(viewer.userId, addDays(week.end, 1), addDays(week.end, 7)),
    loadOwnRequests(viewer.userId),
    loadOwnTeam(viewer.userId),
    viewer.role === "employee" ? null : approvalQueue(viewer, { limit: SHOWN }),
    isHr ? pendingInvitations(viewer, SHOWN) : null,
    isHr ? loadAttention(viewer, year) : null,
    opened ? loadLeaveDetail(viewer, opened) : null,
  ]);
  const chores = [
    { href: "/admin/email", total: attention?.problemEmails ?? 0, one: "failed email" },
    { href: "/admin/balances", total: attention?.negativeBalances ?? 0, one: "negative balance" },
  ].filter((chore) => chore.total > 0);

  return (
    <div className="@container">
      <PageHeader
        title={`Hello, ${viewer.name.split(" ")[0]}`}
        action={
          <Button asChild>
            <Link href="/leave/new" prefetch>Request leave</Link>
          </Button>
        }
      />
      {!waiting ? (
        <div className="grid gap-6 @min-[600px]:grid-cols-2 @min-[900px]:grid-cols-3">
          <LeaveBalance balance={balance} next={nextYear} />
          <NextLeave next={summary.next} today={today} />
          <NextHoliday holidays={holidays} today={today} />
          <WhosAway thisWeek={thisWeek} nextWeek={nextWeek} />
          <YourRequests requests={requests} timezone={timezone} />
          <YourTeam {...team} />
        </div>
      ) : (
        // Two columns; on a phone one, where the order numbers mix the cards of both.
        <div className="flex flex-col gap-6 @min-[860px]:grid @min-[860px]:grid-cols-[minmax(0,1fr)_21rem] @min-[860px]:items-start">
          <div className="contents @min-[860px]:flex @min-[860px]:min-w-0 @min-[860px]:flex-col @min-[860px]:gap-6">
            <Widget id="approve-leave" title="Approve leave" total={waiting.total} more={waiting.total > SHOWN ? { href: "/approvals", label: "View all" } : undefined} className="order-1">
              {waiting.total === 0 ? (
                <div className="border-t border-(--edge) px-6 py-5 max-sm:px-4"><Quiet>Nothing to approve</Quiet></div>
              ) : (
                <ul className="border-t border-(--edge)">
                  {waiting.rows.map((row) => <WaitingRequest key={`${row.id}-${row.version}`} row={row} />)}
                </ul>
              )}
            </Widget>
            {invitations && invitations.total > 0 ? <PendingInvitations {...invitations} timezone={timezone} className="order-3" /> : null}
            {chores.length > 0 ? (
              <Widget id="to-check" title="To check" className="order-6">
                <ul data-panel-list="">
                  {chores.map((chore) => (
                    <li key={chore.href} className="relative transition-colors hover:bg-accent/60">
                      <Link href={chore.href} className="font-medium after:absolute after:inset-0">{count(chore.total, chore.one)}</Link>
                    </li>
                  ))}
                </ul>
              </Widget>
            ) : null}
            {requests.waiting.length > 0 || requests.decision ? <YourRequests requests={requests} timezone={timezone} className="order-7" /> : null}
            {team.people.length > 0 ? <YourTeam {...team} className="order-8" /> : null}
          </div>
          <div className="contents @min-[860px]:flex @min-[860px]:flex-col @min-[860px]:gap-6">
            <YourLeave balance={balance} nextYear={nextYear} next={summary.next} today={today} className="order-2" />
            <WhosAway thisWeek={thisWeek} nextWeek={nextWeek} className="order-4" />
            <NextHoliday holidays={holidays} today={today} className="order-5" />
          </div>
        </div>
      )}

      {detail ? <RequestPeek detail={detail} viewerId={viewer.userId} today={today} timezone={timezone} closed="/" /> : null}
    </div>
  );
}
