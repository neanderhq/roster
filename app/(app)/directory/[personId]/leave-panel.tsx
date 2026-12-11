import Link from "next/link";
import { formatRange } from "@/components/balance-breakdown";
import { StatusBadge } from "@/components/status-badge";
import type { BalanceView } from "@/features/balances/queries";
import type { LeaveListRow } from "@/features/leave/queries";

/** Balance summary and the last five requests. Rendered only for viewers who may see this person's leave. */
export function LeavePanel({ balance, recent }: { balance: BalanceView | null; recent: LeaveListRow[] }) {
  return (
    <section aria-labelledby="leave-heading" className="flex max-w-xl flex-col gap-3">
      <h2 id="leave-heading" className="text-base font-semibold">
        Leave
      </h2>
      {balance ? (
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt className="text-sm text-muted-foreground">Available</dt>
            <dd className="text-2xl font-semibold tabular-nums">{balance.available}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Pending</dt>
            <dd className="text-2xl font-semibold tabular-nums">{balance.pending}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Used</dt>
            <dd className="text-2xl font-semibold tabular-nums">{balance.used}</dd>
          </div>
        </dl>
      ) : null}
      {recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">No leave requests yet.</p>
      ) : (
        <ul aria-label="Recent requests" className="flex flex-col gap-2">
          {recent.map((row) => (
            <li key={row.id} className="flex min-h-11 flex-wrap items-center gap-3 text-sm sm:min-h-0">
              <Link href={`/leave/${row.id}`} className="underline underline-offset-4">
                {formatRange(row.startDate, row.endDate)} {row.startDate.slice(0, 4)}
              </Link>
              <span>{row.workingDays} working {row.workingDays === 1 ? "day" : "days"}</span>
              <StatusBadge status={row.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
