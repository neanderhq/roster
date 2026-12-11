import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { BalanceBreakdown, formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { approvalCount } from "@/features/approvals/queries";
import { loadBalance } from "@/features/balances/queries";
import { leavePageData } from "@/features/leave/page-data";
import { loadAttention } from "@/features/email-admin/queries";
import { loadLeaveSummary, teamAbsences } from "@/features/leave/queries";
import { requireUser } from "@/lib/authz/viewer";
import { monthOf, weekOf } from "@/lib/dates/format";
import { cn } from "@/lib/utils";
import { BalanceCards } from "../balance-cards";

export const metadata = { title: "Dashboard" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `${title.toLowerCase().replace(/[^a-z]+/g, "-")}-heading`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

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
          <Link href="/leave/new" className={cn(buttonVariants())}>
            Request leave
          </Link>
        }
      />
      <div className="flex flex-col gap-8">
        <Section title="My leave">
          {balance ? (
            <BalanceCards
              year={year}
              cards={[
                { id: "available", label: "Available", value: balance.available, detail: `days left in ${year}`, large: true },
                { id: "pending", label: "Pending", value: balance.pending, detail: "waiting for approval" },
                { id: "used", label: "Used", value: balance.used, detail: `${balance.usedTaken} taken · ${balance.usedUpcoming} upcoming` },
              ]}
            >
              <BalanceBreakdown balance={balance} />
            </BalanceCards>
          ) : (
            <EmptyState title="No balance yet" description="HR has not set up your allowance." />
          )}
        </Section>

        <Section title="Your next leave">
          {summary.next ? (
            <p className="text-sm">
              <Link href={requestLink(summary.next.id)} className="font-medium underline underline-offset-4">
                {formatRange(summary.next.startDate, summary.next.endDate)} {summary.next.startDate.slice(0, 4)}
              </Link>{" "}
              · {summary.next.workingDays} working {summary.next.workingDays === 1 ? "day" : "days"}
            </p>
          ) : (
            <EmptyState
              title="No upcoming leave"
              description="Approved leave that has not ended appears here."
              action={
                <Link href="/leave/new" className={cn(buttonVariants())}>
                  Request leave
                </Link>
              }
            />
          )}
        </Section>

        <Section title="Waiting for approval">
          {summary.pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is waiting for approval.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {summary.pending.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
                  <Link href={requestLink(row.id)} className="font-medium underline underline-offset-4">
                    {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
                  </Link>
                  <span>{row.workingDays} working {row.workingDays === 1 ? "day" : "days"}</span>
                  <StatusBadge status="pending" />
                  {row.approver ? <span className="text-muted-foreground">{row.approver}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Out this week on your team">
          {absences.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody on your team is away this week.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {absences.map((absence) => (
                <li key={`${absence.employeeId}-${absence.startDate}`}>
                  <span className="font-medium">{absence.name}</span> · {formatRange(absence.startDate, absence.endDate)}
                </li>
              ))}
            </ul>
          )}
        </Section>
        {approver ? (
          <Section title="Approvals">
            <p className="text-sm">
              <Link href="/approvals" className="font-medium underline underline-offset-4">
                Waiting for you: {waiting}
              </Link>
            </p>
            <h3 className="text-sm font-medium">Your team this month</h3>
            {monthAbsences.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody on your team is away this month.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {monthAbsences.map((absence) => (
                  <li key={`${absence.employeeId}-${absence.startDate}`}>
                    <span className="font-medium">{absence.name}</span> · {formatRange(absence.startDate, absence.endDate)}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        ) : null}
        {attention ? (
          <Section title="Needs attention">
            <ul className="flex flex-col gap-0 text-sm sm:gap-1 [&>li]:flex [&>li]:min-h-11 [&>li]:items-center sm:[&>li]:min-h-0">
              <li>
                <Link href="/admin/staff?status=invited" className="font-medium underline underline-offset-4">
                  Pending invitations: {attention.pendingInvites}
                </Link>
              </li>
              <li>
                <Link href="/admin/email" className="font-medium underline underline-offset-4">
                  Failed or dead emails: {attention.problemEmails}
                </Link>
              </li>
              <li>
                <Link href="/admin/balances" className="font-medium underline underline-offset-4">
                  Negative balances to review: {attention.negativeBalances}
                </Link>
              </li>
            </ul>
          </Section>
        ) : null}
      </div>
    </>
  );
}
