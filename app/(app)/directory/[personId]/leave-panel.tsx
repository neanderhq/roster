import Link from "next/link";
import { Panel, rowClass, rowLink } from "@/components/app/panel";
import { SummaryNumbers } from "@/components/house/summary-numbers";
import { formatDates } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import { KIND_LABELS } from "@/lib/leave-kinds";
import type { BalanceView } from "@/features/balances/queries";
import type { LeaveListRow } from "@/features/leave/queries";

/** Balance summary and the last five requests. Rendered only for viewers who may see this person's leave. */
export function LeavePanel({ balance, recent }: { balance: BalanceView | null; recent: LeaveListRow[] }) {
  return (
    <Panel title="Leave">
      {balance ? (
        <SummaryNumbers
          inset
          label="Leave balance"
          items={([["Available", balance.available], ["Pending", balance.pending], ["Used", balance.used]] as const).map(([label, value]) => ({ label, value, unit: Math.abs(value) === 1 ? "day" : "days" }))}
        />
      ) : null}
      {recent.length === 0 ? (
        <p className="border-t border-(--edge) px-6 py-3.5 text-sm text-muted-foreground">No leave requests yet.</p>
      ) : (
        <ul data-panel-list="" aria-label="Recent requests">
          {recent.map((row) => (
            <li key={row.id} className={rowClass}>
              <Link href={`/leave/${row.id}`} className={`${rowLink} flex-1`}>
                {formatDates(row)}
              </Link>
              <span className="text-muted-foreground">
                {row.workingDays} working {row.workingDays === 1 ? "day" : "days"} · {KIND_LABELS[row.kind]}
              </span>
              <StatusBadge status={row.status} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
