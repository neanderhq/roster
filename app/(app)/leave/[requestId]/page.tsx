import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/status-badge";
import { leavePageData } from "@/features/leave/page-data";
import { loadLeaveDetail, type TimelineEvent } from "@/features/leave/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { formatInstant, formatLongRange } from "@/lib/dates/format";
import { RequestActions } from "./request-actions";

export const metadata = { title: "Leave request" };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function describe(event: TimelineEvent): string {
  const days = event.workingDays === null ? "" : ` (${plural(event.workingDays, "working day")}, ${formatLongRange(event.startDate, event.endDate)})`;
  if (event.from === null) return event.to === "approved" ? `recorded this leave as approved${days}` : `submitted the request${days}`;
  if (event.from === event.to) return event.to === "pending" ? `edited the request${days}` : `recounted the days after a holiday change${days}`;
  if (event.to === "pending") return `edited the request; it needs approval again${days}`;
  if (event.to === "withdrawn" && event.actorId === null) return "withdrew the request automatically";
  const verbs = { approved: "approved the request", rejected: "rejected the request", withdrawn: "withdrew the request", cancelled: "cancelled the leave", pending: "reopened the request" } as const;
  return `${verbs[event.to]}${days}`;
}

export default async function LeaveDetailPage({ params }: { params: Promise<{ requestId: string }> }) {
  const viewer = await authorizePage(policies.submitOwnLeave);
  const { requestId } = await params;
  const detail = await loadLeaveDetail(viewer, requestId);
  if (!detail) notFound();
  const { today, timezone } = await leavePageData();

  const own = detail.employeeId === viewer.userId;
  const future = detail.startDate > today;
  const datesLabel = formatLongRange(detail.startDate, detail.endDate);

  return (
    <>
      <PageHeader title={datesLabel} description={`${detail.employeeName} · ${plural(detail.workingDays, "working day")} · ${detail.startDate.slice(0, 4)}`} />
      <div className="flex max-w-2xl flex-col gap-8">
        <section aria-labelledby="summary-heading" className="flex flex-col gap-3">
          <h2 id="summary-heading" className="text-base font-semibold">
            Summary
          </h2>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Status</dt>
              <dd className="pt-1">
                <StatusBadge status={detail.status} />
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Revision</dt>
              <dd className="text-sm">{detail.revision}</dd>
            </div>
            {detail.approver ? (
              <div>
                <dt className="text-sm text-muted-foreground">Waiting for</dt>
                <dd className="text-sm">{detail.approver.kind === "manager" ? `${own ? "Your manager" : "Their manager"}${detail.approver.name ? ` (${detail.approver.name})` : ""}` : "HR"}</dd>
              </div>
            ) : null}
            {detail.note ? (
              <div className="sm:col-span-2">
                <dt className="text-sm text-muted-foreground">Note</dt>
                <dd className="whitespace-pre-wrap break-words text-sm">{detail.note}</dd>
              </div>
            ) : null}
            {detail.decisionNote ? (
              <div className="sm:col-span-2">
                <dt className="text-sm text-muted-foreground">Decision note</dt>
                <dd className="whitespace-pre-wrap break-words text-sm">{detail.decisionNote}</dd>
              </div>
            ) : null}
          </dl>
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
          ) : (
            <p className="text-sm text-muted-foreground">
              <Link href={`/directory/${detail.employeeId}`} className="underline underline-offset-4">
                View {detail.employeeName}
              </Link>
            </p>
          )}
        </section>

        <section aria-labelledby="timeline-heading" className="flex flex-col gap-3">
          <h2 id="timeline-heading" className="text-base font-semibold">
            Timeline
          </h2>
          <ol className="flex flex-col gap-3 border-l pl-4">
            {detail.events.map((event) => (
              <li key={event.id} className="flex flex-col gap-0.5 text-sm">
                <p>
                  <span className="font-medium">{event.actorName ?? "Neander Employee Directory & Leave"}</span> {describe(event)}
                </p>
                {event.note ? <p className="whitespace-pre-wrap break-words text-muted-foreground">“{event.note}”</p> : null}
                <p className="text-xs text-muted-foreground">
                  <time dateTime={event.at}>{formatInstant(event.at, timezone)}</time> · revision {event.revision}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
