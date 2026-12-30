import type { ReactNode } from "react";
import Link from "next/link";
import { Fragment } from "react";
import { PanelHeading } from "@/components/house/app-shell";
import { CopyInvitationLink } from "@/components/app/invitation-link";
import { PersonAvatar } from "@/components/app/person-avatar";
import { BalanceBreakdown, formatDates } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import type { BalanceView } from "@/features/balances/queries";
import type { OwnRequests, PendingInvitation, Teammate } from "@/features/home/queries";
import type { LeaveListRow, TeamAbsence } from "@/features/leave/queries";
import { formatAhead, formatDay, formatInstantDay } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";
import { KIND_LABELS } from "@/lib/leave-kinds";
import { cn } from "@/lib/utils";
import { DaysLeft } from "./drawers";
import { SendAgain } from "./send-again";

export const SHOWN = 5;
export const count = (total: number, one: string, many = `${one}s`) => `${total} ${total === 1 ? one : many}`;
const quietLink = "text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
const row = "relative -mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors has-[a]:hover:bg-accent/60 max-md:min-h-11";
const wholeRow = "truncate font-medium after:absolute after:inset-0";

/** One card of the dashboard. `total` stands beside its title. */
export function Widget({ id, title, total, more, className, children }: { id: string; title: string; total?: number; more?: { href: string; label: string }; className?: string; children: ReactNode }) {
  return (
    <section data-panel="" aria-labelledby={id} className={cn("flex min-w-0 flex-col [&>[data-panel-head]]:flex-nowrap! [&>[data-panel-head]>:first-child]:basis-auto!", className)}>
      <PanelHeading
        id={id}
        title={
          <>
            {title}
            {total ? <> <span className="ml-1 font-normal text-muted-foreground tabular-nums">{total}</span></> : null}
          </>
        }
      >
        {more ? <Link href={more.href} className={quietLink}>{more.label}</Link> : null}
      </PanelHeading>
      {children}
    </section>
  );
}
const Body = ({ children }: { children: ReactNode }) => <div className="@container flex flex-1 flex-col border-t border-(--edge) px-6 py-5 text-sm">{children}</div>;
export const Quiet = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

/** Days left as a number and as a bar. Pressing the number shows how it is worked out. */
function Balance({ balance, small = false }: { balance: BalanceView; small?: boolean }) {
  const total = balance.allowance + balance.opening + balance.adjustments;
  const parts = [
    { days: balance.usedTaken, label: "used", look: "bg-foreground/70" },
    { days: balance.usedUpcoming, label: "planned", look: "bg-primary" },
    { days: balance.pending, label: "waiting", look: "bg-status-pending-fg" },
    { days: Math.max(0, balance.available), label: "left", look: "bg-foreground/15" },
  ].filter((part) => part.days > 0);
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <DaysLeft year={balance.year} available={balance.available} small={small}>
          <BalanceBreakdown balance={balance} />
        </DaysLeft>
        <span className="text-sm text-muted-foreground">of {total}</span>
      </div>
      {parts.length > 0 ? (
        <>
          {/* Every progress bar is 8 px thick. The taller line of the big number has more room under it, so both bars sit equally far from their text. */}
          <div aria-hidden="true" data-progress="" className={cn("flex h-2 gap-0.5 overflow-hidden rounded-full", small ? "mt-2" : "mt-1")}>
            {parts.map((part) => <span key={part.label} className={part.look} style={{ flex: `${part.days} 1 0` }} />)}
          </div>
          {parts.length > 1 ? (
            <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {parts.map((part) => (
                <li key={part.label} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={cn("size-2 rounded-full", part.look)} />
                  {part.days} {part.label}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** This year's balance, and in December next year's, because that is the one people plan with. */
function Balances({ balance, next }: { balance: BalanceView | null; next: BalanceView | null }) {
  if (!balance) return <Quiet>HR has not set up your allowance yet.</Quiet>;
  return (
    <>
      <Balance balance={balance} />
      {next ? <div className="mt-4 border-t border-(--edge) pt-4"><Balance balance={next} small /></div> : null}
    </>
  );
}

function NextLeaveLine({ next, today }: { next: LeaveListRow; today: IsoDate }) {
  const now = next.startDate <= today;
  return (
    <div className="relative -mx-2 rounded-lg px-2 py-1 transition-colors hover:bg-accent/60">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Link href={`/?request=${next.id}`} scroll={false} prefetch={false} className="text-base font-semibold after:absolute after:inset-0">{formatDates(next)}</Link>
        <StatusBadge status={next.status} />
      </div>
      <p className="mt-1 text-muted-foreground">{count(next.workingDays, "working day")} · {KIND_LABELS[next.kind]}</p>
      <p className="mt-1">{now ? `Away now, until ${formatDay(next.endDate)}` : formatAhead(today, next.startDate).replace(/^./, (letter) => letter.toUpperCase())}</p>
    </div>
  );
}

export function LeaveBalance(props: { balance: BalanceView | null; next: BalanceView | null }) {
  return (
    <Widget id="leave-balance" title="Leave balance">
      <Body><Balances {...props} /></Body>
    </Widget>
  );
}

export function NextLeave({ next, today }: { next: LeaveListRow | null; today: IsoDate }) {
  return (
    <Widget id="next-leave" title="Next leave" more={{ href: "/leave", label: "My leave" }}>
      <Body>
        {next ? <NextLeaveLine next={next} today={today} /> : (
          <>
            <Quiet>No leave planned.</Quiet>
            <Button asChild variant="outline" className="mt-3 self-start"><Link href="/leave/new" prefetch={false}>Request leave</Link></Button>
          </>
        )}
      </Body>
    </Widget>
  );
}

/** Balance and next leave in one, for people who approve. */
export function YourLeave({ balance, nextYear, next, today, className }: { balance: BalanceView | null; nextYear: BalanceView | null; next: LeaveListRow | null; today: IsoDate; className?: string }) {
  return (
    <Widget id="your-leave" title="Your leave" more={{ href: "/leave", label: "My leave" }} className={className}>
      <Body>
        <Balances balance={balance} next={nextYear} />
        <div className="mt-4 border-t border-(--edge) pt-4">
          {next ? <><p className="mb-1 text-xs text-muted-foreground">Next leave</p><NextLeaveLine next={next} today={today} /></> : <Quiet>No leave planned.</Quiet>}
        </div>
      </Body>
    </Widget>
  );
}

export function NextHoliday({ holidays, today, className }: { holidays: Readonly<Record<string, string>>; today: IsoDate; className?: string }) {
  const [first, ...rest] = Object.entries(holidays).filter(([date]) => date >= today).slice(0, 4) as Array<[IsoDate, string]>;
  return (
    <Widget id="next-holiday" title="Next holiday" more={{ href: "/calendar", label: "Calendar" }} className={className}>
      <Body>
        {first ? (
          <>
            <p className="text-base font-semibold break-words">{first[1]}</p>
            <p className="mt-1 text-muted-foreground">{formatDay(first[0])} {first[0].slice(0, 4)} · {formatAhead(today, first[0])}</p>
            {rest.length > 0 ? (
              <ul aria-label="Holidays after that" className="mt-3 flex flex-col gap-1.5 border-t border-(--edge) pt-3">
                {rest.map(([date, name]) => (
                  <li key={date} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 truncate" title={name}>{name}</span>
                    <time dateTime={date} className="flex-none text-muted-foreground">{formatDay(date)}</time>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : <Quiet>No holidays are set yet.</Quiet>}
      </Body>
    </Widget>
  );
}

const absenceKey = (item: TeamAbsence) => `${item.employeeId}-${item.startDate}-${item.startsAtNoon}`;

/** Names and dates only, never the kind of leave. */
export function WhosAway({ thisWeek, nextWeek, className }: { thisWeek: TeamAbsence[]; nextWeek: TeamAbsence[]; className?: string }) {
  const seen = new Set(thisWeek.map(absenceKey));
  const groups = [["This week", thisWeek], ["Next week", nextWeek.filter((item) => !seen.has(absenceKey(item)))]] as const;
  const shown = groups.filter(([, rows]) => rows.length > 0);
  return (
    <Widget id="whos-away" title="Who's away" more={{ href: "/calendar", label: "Calendar" }} className={className}>
      <Body>
        {shown.length === 0 ? <Quiet>Nobody is away this week or next</Quiet> : shown.map(([title, rows]) => (
          <div key={title} className="[&+&]:mt-4">
            <h3 className="mb-1 text-xs leading-5 text-muted-foreground">{title}</h3>
            <ul>
              {rows.slice(0, SHOWN).map((item) => (
                <li key={absenceKey(item)} className={row}>
                  <PersonAvatar id={item.employeeId} name={item.name} size="small" />
                  <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
                    <Link href={`/directory/${item.employeeId}`} scroll={false} prefetch={false} className={wholeRow} title={item.name}>{item.name}</Link>
                    <span className="text-muted-foreground">{formatDates(item, false)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {rows.length > SHOWN ? <Link href="/calendar" className={`${quietLink} mt-1 inline-block`}>{rows.length - SHOWN} more</Link> : null}
          </div>
        ))}
      </Body>
    </Widget>
  );
}

export function YourRequests({ requests: { waiting, approver, decision }, timezone, className }: { requests: OwnRequests; timezone: string; className?: string }) {
  const line = (item: OwnRequests["waiting"][number] | NonNullable<OwnRequests["decision"]>, status: "pending" | "approved" | "rejected", text: ReactNode) => (
    <li key={item.id} className="relative -mx-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/60">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Link href={`/?request=${item.id}`} scroll={false} prefetch={false} className="font-medium after:absolute after:inset-0">{formatDates(item)}</Link>
        <StatusBadge status={status} />
      </div>
      <p className="text-muted-foreground">{text}</p>
    </li>
  );
  return (
    <Widget id="your-requests" title="Your requests" more={{ href: "/leave", label: "My leave" }} className={className}>
      <Body>
        {waiting.length === 0 && !decision ? <Quiet>No open requests</Quiet> : (
          <ul className="flex flex-col gap-1">
            {waiting.slice(0, SHOWN).map((item) => line(item, "pending", <>{approver ? `Waiting for ${approver}` : "Nobody can approve this yet"} since {formatInstantDay(item.since, timezone)}</>))}
            {waiting.length > SHOWN ? <li><Link href="/leave?tab=pending" className={quietLink}>{waiting.length - SHOWN} more</Link></li> : null}
            {decision ? line(decision, decision.status, <>{decision.status === "approved" ? "Approved" : "Rejected"}{decision.by ? ` by ${decision.by}` : ""} on {formatInstantDay(decision.at, timezone)}</>) : null}
          </ul>
        )}
      </Body>
    </Widget>
  );
}

export function YourTeam({ people, lead, className }: { people: Teammate[]; lead: string | null; className?: string }) {
  return (
    <Widget id="your-team" title="Your team" more={people.length > SHOWN && lead ? { href: `/directory?manager=${encodeURIComponent(lead)}`, label: "View all" } : undefined} className={className}>
      <Body>
        {people.length === 0 ? <Quiet>Your manager and teammates appear here.</Quiet> : (
          <ul className="gap-x-10 @min-[560px]:grid @min-[560px]:grid-cols-2">
            {people.slice(0, SHOWN).map((person) => (
              <li key={person.id} className={row}>
                <PersonAvatar id={person.id} name={person.name} size="small" />
                <span className="min-w-0 flex-1">
                  <Link href={`/directory/${person.id}`} scroll={false} prefetch={false} className={cn(wholeRow, "block")} title={person.name}>{person.name}</Link>
                  {person.isManager || person.title ? <span className="block truncate text-xs text-muted-foreground">{[person.isManager ? "Your manager" : null, person.title].filter(Boolean).join(" · ")}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Body>
    </Widget>
  );
}

export function PendingInvitations({ rows, total, timezone, className }: { rows: PendingInvitation[]; total: number; timezone: string; className?: string }) {
  return (
    <Widget id="pending-invitations" title="Pending invitations" total={total} more={total > SHOWN ? { href: "/directory?status=invited", label: "View all" } : undefined} className={className}>
      <ul data-panel-list="">
        {rows.map((person) => (
          <li key={person.id}>
            <PersonAvatar id={person.id} name={person.name} size="small" />
            <div className="min-w-0 flex-1">
              <Link href={`/directory/${person.id}`} scroll={false} prefetch={false} className="block truncate font-medium underline-offset-4 hover:underline" title={person.name}>{person.name}</Link>
              <p className="text-muted-foreground">
                {[`Invited ${formatInstantDay(person.invitedAt, timezone)}`, ...(person.delivery !== "sent" && !person.expired ? [<span key="unsent" className="text-status-pending-fg">not sent by email</span>] : []), person.expired ? <span key="expired" className="text-status-pending-fg">link ran out {formatInstantDay(person.expiresAt, timezone)}</span> : `link works until ${formatInstantDay(person.expiresAt, timezone)}`].map((part, index) => <Fragment key={index}>{index ? " · " : ""}{part}</Fragment>)}
              </p>
            </div>
            {person.delivery !== "sent" && !person.expired ? <CopyInvitationLink userId={person.id} name={person.name} named /> : <SendAgain userId={person.id} name={person.name} />}
          </li>
        ))}
      </ul>
    </Widget>
  );
}
