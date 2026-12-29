import { InitialsAvatar } from "@/components/house/initials-avatar";
import { Fact, Facts } from "@/components/app/panel";
import { formatInstant, formatLongRange } from "@/lib/dates/format";
import type { LeaveDetail, TimelineEvent } from "@/features/leave/queries";
import { DecisionActions } from "../../approvals/decision";
import { RequestActions } from "./request-actions";

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function describe(event: TimelineEvent): string {
  const days = event.workingDays === null ? "" : ` (${plural(event.workingDays, "working day")}, ${formatLongRange(event.startDate, event.endDate)})`;
  if (event.from === null) return event.to === "approved" ? `recorded this leave as approved${days}` : `submitted the request${days}`;
  if (event.from === event.to) return event.to === "pending" ? `edited the request${days}` : `recounted the days after a holiday change${days}`;
  if (event.to === "pending") return `edited the request; it needs approval again${days}`;
  if (event.to === "withdrawn" && event.actorId === null) return "withdrew the request automatically";
  const verbs = { approved: "approved the request", rejected: "rejected the request", withdrawn: "withdrew the request", cancelled: "cancelled the leave", pending: "reopened the request" } as const;
  return `${verbs[event.to]}${days}`;
}

/** What the request says and what the viewer may do with it. Shared by its page and the drawer. */
export function RequestSummary({ detail, viewerId, today }: { detail: LeaveDetail; viewerId: string; today: string }) {
  const own = detail.employeeId === viewerId;
  const future = detail.startDate > today;
  const datesLabel = formatLongRange(detail.startDate, detail.endDate);
  return (
    <>
      <Facts>
        <Fact label="Working days">{detail.workingDays}</Fact>
        <Fact label="Revision">{detail.revision}</Fact>
        {detail.approver ? (
          <Fact label="Waiting for" wide>
            {detail.approver.kind === "manager" ? `${own ? "Your manager" : "Their manager"}${detail.approver.name ? ` (${detail.approver.name})` : ""}` : "HR"}
          </Fact>
        ) : null}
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
      {own ? (
        <RequestActions
          requestId={detail.id}
          version={detail.version}
          datesLabel={datesLabel}
          canEdit={detail.status === "pending" || (detail.status === "approved" && future)}
          editNeedsApproval={detail.status === "approved"}
          canWithdraw={detail.status === "pending"}
          canCancel={detail.status === "approved" && future}
        />
      ) : null}
      {detail.canDecide ? <DecisionActions key={detail.version} request={detail} /> : null}
    </>
  );
}

export function RequestTimeline({ detail, timezone }: { detail: LeaveDetail; timezone: string }) {
  return (
    <ol data-panel-list="">
      {detail.events.map((event) => (
        <li key={event.id}>
          <InitialsAvatar id={event.actorId} name={event.actorName} size="small" />
          <div className="min-w-0 flex-1">
            <p>
              <span className="font-medium">{event.actorName ?? "Neander Employee Directory & Leave"}</span> {describe(event)}
            </p>
            {event.note ? <p className="break-words whitespace-pre-wrap text-muted-foreground">“{event.note}”</p> : null}
            <p className="text-xs text-muted-foreground">
              <time dateTime={event.at}>{formatInstant(event.at, timezone)}</time> · revision {event.revision}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
