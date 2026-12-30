import Link from "next/link";
import { PersonAvatar } from "@/components/app/person-avatar";
import { LeaveDays } from "@/components/app/leave-days";
import { Fact, Facts } from "@/components/app/panel";
import { loadBalance } from "@/features/balances/queries";
import { leavePageData } from "@/features/leave/page-data";
import { NO_WORKING_DAYS_NOTE, WORKING_DAYS_NOTE } from "@/features/leave/holiday-hook";
import { KIND_LABELS, usesAllowance } from "@/lib/leave-kinds";
import { formatInstant, formatLeave, formatLongRange, halfDayNote } from "@/lib/dates/format";
import type { LeaveDetail, TimelineEvent } from "@/features/leave/queries";
import { DecisionActions } from "../../approvals/decision";
import { RequestActions } from "./request-actions";

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** What an edit changed, from the entry before it. */
function changes(event: TimelineEvent, before: TimelineEvent | undefined): string {
  if (!before) return "changed the note";
  const kind = before.kind === event.kind ? "" : `changed ${KIND_LABELS[before.kind].toLowerCase()} to ${KIND_LABELS[event.kind].toLowerCase()}`;
  const [from, to] = [formatLeave(before), formatLeave(event)];
  if (from === to) return kind || "changed the note";
  const days = before.workingDays !== event.workingDays && before.workingDays !== null && event.workingDays !== null ? ` (${before.workingDays} to ${plural(event.workingDays, "working day")})` : "";
  return `${kind ? `${kind} and ` : ""}changed the dates from ${from} to ${to}${days}`;
}

function describe(event: TimelineEvent, before: TimelineEvent | undefined): string {
  const days = event.workingDays === null ? "" : ` (${plural(event.workingDays, "working day")}, ${formatLeave(event)})`;
  if (event.from === null) return event.to === "approved" ? `recorded this leave as approved${days}` : `submitted the request${days}`;
  if (event.from === event.to) return event.to === "pending" && event.revision !== before?.revision ? changes(event, before) : `recounted the days after a change of ${event.note === WORKING_DAYS_NOTE ? "working days" : "holidays"}${days}`;
  if (event.to === "pending") return `${changes(event, before)}; it needs approval again`;
  if (event.to === "withdrawn" && event.actorId === null) return event.note === NO_WORKING_DAYS_NOTE ? "withdrew the request, because the person no longer works on these days" : "withdrew the request automatically";
  const verbs = { approved: "approved the request", rejected: "rejected the request", withdrawn: "withdrew the request", cancelled: "cancelled the leave" } as const;
  return `${verbs[event.to]}${days}`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const times = (count: number) => (count === 1 ? "once" : count === 2 ? "twice" : `${count} times`);

/** The facts of a request with its days. Shared by its page and the drawer. */
export async function RequestSummary({ detail, viewerId, today }: { detail: LeaveDetail; viewerId: string; today: string }) {
  const own = detail.employeeId === viewerId;
  const open = detail.status === "pending" || detail.status === "approved";
  const { holidays, today: now } = await leavePageData();
  // Everyone who may open a request may see that person's balance.
  const balance = open && usesAllowance(detail.kind) ? await loadBalance(detail.employeeId, Number(detail.startDate.slice(0, 4)), now) : null;
  const decision = detail.events.findLast((event) => event.to === detail.status && event.from !== event.to && event.actorName);
  const by = detail.status === "pending" ? null : detail.recordedBy ? "Recorded by" : detail.status === "approved" || detail.status === "rejected" ? "Decided by" : detail.status === "cancelled" ? "Cancelled by" : "Withdrawn by";
  return (
    <>
      <Facts row>
        {own ? null : (
          <Fact label="Person">
            <Link href={`/directory/${detail.employeeId}`} scroll={false} prefetch={false} className="inline-flex items-center gap-2 font-medium underline-offset-4 hover:underline">
              <PersonAvatar id={detail.employeeId} name={detail.employeeName} size="tiny" />
              {detail.employeeName}
            </Link>
          </Fact>
        )}
        <Fact label="Dates">
          {formatLongRange(detail.startDate, detail.endDate)} {detail.startDate.slice(0, 4)}
          {halfDayNote(detail) ? <span className="block text-muted-foreground">{capital(halfDayNote(detail))}</span> : null}
          {detail.revision > 1 ? <span className="block text-muted-foreground">Changed {times(detail.revision - 1)}</span> : null}
          {detail.status === "approved" && detail.startDate <= today && detail.endDate >= today ? <span className="block text-muted-foreground">Away now</span> : null}
        </Fact>
        <Fact label="Kind">{KIND_LABELS[detail.kind]}</Fact>
        <Fact label="Working days">{detail.workingDays}</Fact>
        {detail.approver ? (
          <Fact label="Waiting for">
            {detail.approver.kind === "manager" ? `${own ? "Your manager" : "Their manager"}${detail.approver.name ? ` (${detail.approver.name})` : ""}` : "HR"}
          </Fact>
        ) : by && decision ? (
          <Fact label={by}>{decision.actorName}</Fact>
        ) : null}
        {balance ? <Fact label="Balance after">{plural(balance.available, "day")} left in {balance.year}</Fact> : null}
        {detail.note ? (
          <Fact label="Note" wide>
            <span className="whitespace-pre-wrap">{detail.note}</span>
          </Fact>
        ) : null}
        {detail.decisionNote ? (
          <Fact label="Decision note" wide>
            <span className="whitespace-pre-wrap">{detail.decisionNote}</span>
          </Fact>
        ) : null}
      </Facts>
      {open ? <LeaveDays start={detail.startDate} end={detail.endDate} startsAtNoon={detail.startsAtNoon} endsAtNoon={detail.endsAtNoon} weekdays={detail.weekdays} holidays={holidays} waiting={detail.status === "pending"} /> : null}
    </>
  );
}

/** The viewer's buttons for a request, or null when there is nothing they can do. */
export function requestButtons(detail: LeaveDetail, viewerId: string, today: string) {
  if (detail.canDecide) return <DecisionActions key={detail.version} request={detail} />;
  const own = detail.employeeId === viewerId;
  const future = detail.startDate > today;
  if (!own || !(detail.status === "pending" || (detail.status === "approved" && future))) return null;
  return (
    <RequestActions
      requestId={detail.id}
      version={detail.version}
      dates={{ start: detail.startDate, end: detail.endDate }}
      datesLabel={formatLeave(detail)}
      canEdit
      canWithdraw={detail.status === "pending"}
      canCancel={detail.status === "approved"}
    />
  );
}

export function RequestActivity({ detail, timezone }: { detail: LeaveDetail; timezone: string }) {
  return (
    <ol data-panel-list="">
      {detail.events.map((event, index) => (
        <li key={event.id}>
          <PersonAvatar id={event.actorId} name={event.actorName} size="small" />
          <div className="min-w-0 flex-1">
            <p>
              <span className="font-medium">{event.actorName ?? "Neander Employee Directory & Leave"}</span> {describe(event, detail.events[index - 1])}
            </p>
            {event.note ? <p className="break-words whitespace-pre-wrap text-muted-foreground">“{event.note}”</p> : null}
            <p className="text-xs text-muted-foreground">
              <time dateTime={event.at}>{formatInstant(event.at, timezone)}</time>
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
