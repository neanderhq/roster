import { halfDayNote } from "@/lib/dates/format";
import { KIND_LABELS } from "@/lib/leave-kinds";
import type { BalanceView, BreakdownLine } from "@/features/balances/queries";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function day(date: string) {
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

export function formatRange(start: string, end: string) {
  if (start === end) return day(start);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return sameMonth ? `${Number(start.slice(8, 10))}–${day(end)}` : `${day(start)} – ${day(end)}`;
}

/** The short range with its half days and year: "7–9 Jun, from midday" and "2027". */
export function formatDates(leave: { startDate: string; endDate: string; startsAtNoon?: boolean; endsAtNoon?: boolean }, withYear = true) {
  const note = halfDayNote(leave);
  return `${formatRange(leave.startDate, leave.endDate)}${withYear ? ` ${leave.startDate.slice(0, 4)}` : ""}${note ? `, ${note}` : ""}`;
}

function line(row: BreakdownLine) {
  const holidays = row.holidaysExcluded > 0 ? `, ${row.holidaysExcluded} ${row.holidaysExcluded === 1 ? "holiday" : "holidays"}` : "";
  return `${row.workingDays} (${formatRange(row.startDate, row.endDate)}${holidays})`;
}

function Term({ label, value, children, negative }: { label: string; value: string; children?: React.ReactNode; negative?: boolean }) {
  return (
    <div className="flex flex-col gap-1 border-b border-(--edge) py-2.5 last:border-b-0">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="text-sm font-medium">{label}</dt>
        <dd className={`text-sm tabular-nums ${negative ? "font-semibold text-destructive" : ""}`}>{value}</dd>
      </div>
      {children}
    </div>
  );
}

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

/**
 * Every term of a balance with the rows behind it, for example
 * "Used 7 = 4 (1–5 Mar, 1 holiday) + 3 (12–14 Apr)". Server-renderable; the HR table and the
 * employee balance screens share it.
 */
export function BalanceBreakdown({ balance }: { balance: BalanceView }) {
  const taken = balance.breakdown.filter((row) => row.status === "approved" && row.taken);
  const upcoming = balance.breakdown.filter((row) => row.status === "approved" && !row.taken);
  const pending = balance.breakdown.filter((row) => row.status === "pending");
  const sum = (rows: BreakdownLine[]) => (rows.length ? ` = ${rows.map(line).join(" + ")}` : "");
  return (
    <dl aria-label={`Balance for ${balance.year}`} className="flex flex-col">
      <Term label="Annual allowance" value={String(balance.allowance)} />
      <Term label="Opening balance" value={signed(balance.opening)}>
        {balance.carriedOver > 0 ? <p className="text-sm text-muted-foreground">{balance.carriedOver} carried over from {balance.year - 1}</p> : null}
      </Term>
      <Term label="Adjustments" value={signed(balance.adjustments)}>
        {balance.adjustmentLines.length > 0 ? (
          <ul className="flex flex-col gap-0.5 text-sm text-muted-foreground" aria-label="Adjustments">
            {balance.adjustmentLines.map((adjustment) => (
              <li key={adjustment.id}>
                {signed(adjustment.deltaDays)}: {adjustment.reason} ({adjustment.actorName})
              </li>
            ))}
          </ul>
        ) : null}
      </Term>
      <Term label="Used (taken)" value={String(balance.usedTaken)}>
        {taken.length ? <p className="text-sm text-muted-foreground">Used {balance.usedTaken}{sum(taken)}</p> : null}
      </Term>
      <Term label="Used (upcoming)" value={String(balance.usedUpcoming)}>
        {upcoming.length ? <p className="text-sm text-muted-foreground">Upcoming {balance.usedUpcoming}{sum(upcoming)}</p> : null}
      </Term>
      <Term label="Pending" value={String(balance.pending)}>
        {pending.length ? <p className="text-sm text-muted-foreground">Pending {balance.pending}{sum(pending)}</p> : null}
      </Term>
      <Term label="Available" value={String(balance.available)} negative={balance.available < 0} />
      {balance.otherKinds.map(({ kind, days }) => (
        <Term key={kind} label={KIND_LABELS[kind]} value={String(days)}>
          <p className="text-sm text-muted-foreground">Not taken from the allowance</p>
        </Term>
      ))}
    </dl>
  );
}
