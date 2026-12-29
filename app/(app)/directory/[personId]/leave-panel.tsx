import Link from "next/link";
import { Panel, rowClass, rowLink } from "@/components/app/panel";
import { formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import type { BalanceView } from "@/features/balances/queries";
import type { LeaveListRow } from "@/features/leave/queries";

/** Balance summary and the last five requests. Rendered only for viewers who may see this person's leave. */
export function LeavePanel({ balance, recent }: { balance: BalanceView | null; recent: LeaveListRow[] }) {
  return (
    <Panel title="Leave">
      {balance ? (
        <dl className="grid grid-cols-3 gap-3 border-t border-(--edge) px-6 py-5 max-sm:px-4">
          {(["available", "pending", "used"] as const).map((term) => (
            <div key={term}>
              <dt className="text-sm text-muted-foreground first-letter:uppercase">{term}</dt>
              <dd className="mt-0.5 text-2xl leading-8 font-semibold tabular-nums">{balance[term]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {recent.length === 0 ? (
        <p className="border-t border-(--edge) px-6 py-3.5 text-sm text-muted-foreground max-sm:px-4">No leave requests yet.</p>
      ) : (
        <ul data-panel-list="" aria-label="Recent requests">
          {recent.map((row) => (
            <li key={row.id} className={rowClass}>
              <Link href={`/leave/${row.id}`} className={`${rowLink} flex-1`}>
                {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
              </Link>
              <span className="text-muted-foreground">
                {row.workingDays} working {row.workingDays === 1 ? "day" : "days"}
              </span>
              <StatusBadge status={row.status} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
