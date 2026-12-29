import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { BalanceBreakdown, formatRange } from "@/components/balance-breakdown";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { approvalQueue } from "@/features/approvals/queries";
import { loadBalance } from "@/features/balances/queries";
import { loadAttention } from "@/features/email-admin/queries";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail, loadLeaveSummary, teamAbsences, type TeamAbsence } from "@/features/leave/queries";
import { requireUser } from "@/lib/authz/viewer";
import { formatLongRange, monthOf, weekOf } from "@/lib/dates/format";
import { param, type SearchParams } from "@/lib/url";
import { RequestSummary, RequestTimeline } from "../leave/[requestId]/request-detail";
import { DaysLeft, RequestDrawer } from "./drawers";
import { WaitingRequest } from "./needs-you";

export const metadata = { title: "Dashboard" };

const SHOWN = 5;
const count = (total: number, one: string, many = `${one}s`) => `${total} ${total === 1 ? one : many}`;
const quietLink = "text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";

/** Three questions: what needs you, how is your own leave, who is away. */
export default async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireUser();
  const opened = param(await searchParams, "request");
  const { today, year, timezone } = await leavePageData();
  const week = weekOf(today);
  const month = monthOf(today);
  const approver = viewer.role !== "employee";
  const [balance, summary, thisWeek, wholeMonth, waiting, attention, detail] = await Promise.all([
    loadBalance(viewer.userId, year, today),
    loadLeaveSummary(viewer.userId, today),
    teamAbsences(viewer.userId, week.start, week.end),
    teamAbsences(viewer.userId, month.start, month.end),
    approver ? approvalQueue(viewer, { limit: SHOWN }) : null,
    viewer.role === "hr_admin" ? loadAttention(viewer, year) : null,
    opened ? loadLeaveDetail(viewer, opened) : null,
  ]);
  const inWeek = new Set(thisWeek.map(absenceKey));
  const laterThisMonth = wholeMonth.filter((row) => row.endDate >= today && !inWeek.has(absenceKey(row)));

  const chores = [
    { href: "/admin/staff?status=invited", total: attention?.pendingInvites ?? 0, one: "pending invitation" },
    { href: "/admin/email", total: attention?.problemEmails ?? 0, one: "failed email" },
    { href: "/admin/balances", total: attention?.negativeBalances ?? 0, one: "negative balance" },
  ].filter((chore) => chore.total > 0);

  return (
    <>
      <PageHeader
        title={`Hello, ${viewer.name.split(" ")[0]}`}
        action={
          <Button asChild>
            <Link href="/leave/new" prefetch>Request leave</Link>
          </Button>
        }
      />
      <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-10">
          {!waiting ? null : waiting.total + chores.length === 0 ? (
            <p className="text-sm text-muted-foreground">You&apos;re all caught up</p>
          ) : (
            <Section id="needs-you" title="Needs you" more={waiting.total > SHOWN ? { href: "/approvals", label: `View all ${waiting.total}` } : undefined}>
              <ul data-panel="" className="overflow-clip">
                {waiting.rows.map((row) => (
                  <WaitingRequest key={`${row.id}-${row.version}`} row={row} />
                ))}
                {chores.map((chore) => (
                  <li key={chore.href} className="relative border-t border-(--edge) px-5 py-3.5 text-sm transition-colors first:border-t-0 hover:bg-accent/60 max-sm:px-4">
                    <Link href={chore.href} className="font-medium after:absolute after:inset-0">
                      {count(chore.total, chore.one)}
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section id="your-leave" title="Your leave">
            {balance ? (
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <DaysLeft year={year} available={balance.available}>
                  <BalanceBreakdown balance={balance} />
                </DaysLeft>
                <p className="text-sm text-muted-foreground">
                  {[
                    [balance.usedTaken, "taken"],
                    [balance.usedUpcoming, "upcoming"],
                    [balance.pending, "waiting"],
                  ]
                    .filter(([total]) => total)
                    .map(([total, label]) => `${total} ${label}`)
                    .join(" · ")}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">HR has not set up your allowance yet.</p>
            )}
            {summary.next || summary.pending.length > 0 ? (
              <ul className="mt-3 flex flex-col">
                {summary.next ? (
                  <OwnRow row={summary.next}>{summary.next.startDate <= today ? "Away now" : "Next leave"}</OwnRow>
                ) : null}
                {summary.pending.slice(0, SHOWN).map((row) => (
                  <OwnRow key={row.id} row={row}>
                    Waiting for {row.approver === "Your manager" ? "your manager" : (row.approver ?? "approval")}
                  </OwnRow>
                ))}
                {summary.pending.length > SHOWN ? (
                  <li className="pt-2">
                    <Link href="/leave" className={quietLink}>{summary.pending.length - SHOWN} more in My leave</Link>
                  </li>
                ) : null}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">No leave planned.</p>
            )}
          </Section>
        </div>

        <Section id="whos-away" title="Who's away" more={{ href: "/calendar", label: "Calendar" }}>
          {thisWeek.length > 0 ? <Away title="This week" rows={thisWeek} /> : <p className="text-sm text-muted-foreground">Nobody is away this week</p>}
          {laterThisMonth.length > 0 ? <Away title="This month" rows={laterThisMonth} /> : null}
        </Section>
      </div>

      {detail ? (
        <RequestDrawer
          key={detail.id}
          title={detail.employeeId === viewer.userId ? "Your leave request" : `${detail.employeeName}'s leave request`}
          description={
            <span className="flex flex-wrap items-center gap-2">
              {formatLongRange(detail.startDate, detail.endDate)} {detail.startDate.slice(0, 4)} <StatusBadge status={detail.status} />
            </span>
          }
        >
          <RequestSummary detail={detail} viewerId={viewer.userId} today={today} />
          <section aria-label="Timeline" className="-mx-6 max-sm:-mx-4 [&_li]:border-t-0 max-sm:[&_li]:px-4">
            <RequestTimeline detail={detail} timezone={timezone} />
          </section>
        </RequestDrawer>
      ) : null}
    </>
  );
}

const absenceKey = (row: TeamAbsence) => `${row.employeeId}-${row.startDate}`;

/** A heading with its content straight under it: no box and no line. */
function Section({ id, title, more, children }: { id: string; title: string; more?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-base leading-6 font-semibold">{title}</h2>
        {more ? <Link href={more.href} className={quietLink}>{more.label}</Link> : null}
      </div>
      {children}
    </section>
  );
}

function OwnRow({ row, children }: { row: { id: string; startDate: string; endDate: string; workingDays: number }; children: ReactNode }) {
  return (
    <li className="relative -mx-2 flex flex-wrap items-baseline justify-between gap-x-4 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-accent/60">
      <span>
        <Link href={`/?request=${row.id}`} scroll={false} prefetch={false} className="font-medium after:absolute after:inset-0">
          {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
        </Link>
        <span className="text-muted-foreground"> · {count(row.workingDays, "working day")}</span>
      </span>
      <span className="text-muted-foreground">{children}</span>
    </li>
  );
}

/** People with dates. A long list ends in the calendar. */
function Away({ title, rows }: { title: string; rows: TeamAbsence[] }) {
  return (
    <div className="[&+&]:mt-5">
      <h3 className="mb-1 text-xs leading-5 text-muted-foreground">{title}</h3>
      <ul>
        {rows.slice(0, SHOWN).map((row) => (
          <li key={absenceKey(row)} className="relative -mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-accent/60">
            <InitialsAvatar id={row.employeeId} name={row.name} size="small" />
            <Link href={`/directory/${row.employeeId}`} className="min-w-0 flex-1 truncate font-medium after:absolute after:inset-0">{row.name}</Link>
            <span className="text-muted-foreground">{formatRange(row.startDate, row.endDate)}</span>
          </li>
        ))}
      </ul>
      {rows.length > SHOWN ? <Link href="/calendar" className={`${quietLink} mt-1 inline-block`}>{rows.length - SHOWN} more</Link> : null}
    </div>
  );
}
