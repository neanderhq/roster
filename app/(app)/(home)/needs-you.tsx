"use client";

import Link from "next/link";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { formatDates } from "@/components/balance-breakdown";
import { KIND_LABELS } from "@/lib/leave-kinds";
import type { QueueRow } from "@/features/approvals/queries";
import { useDecision } from "../approvals/decision";

/** One waiting request on the dashboard, decided with the same buttons and rules as in Approvals. */
export function WaitingRequest({ row }: { row: QueueRow }) {
  const { buttons, notice } = useDecision(row, "outline");
  return (
    <li className="relative flex flex-col gap-3 border-t border-(--edge) px-5 py-4 transition-colors first:border-t-0 has-[a:hover]:bg-accent/60 max-sm:px-4">
      <div className="flex flex-wrap items-center gap-3">
        <InitialsAvatar id={row.employeeId} name={row.employeeName} />
        <div className="min-w-0 flex-1 text-sm">
          <Link href={`/?request=${row.id}`} scroll={false} prefetch={false} className="block truncate font-medium after:absolute after:inset-0">
            {row.employeeName}
          </Link>
          <p className="text-muted-foreground">
            {formatDates(row)} · {row.workingDays} working {row.workingDays === 1 ? "day" : "days"} · {KIND_LABELS[row.kind]}
          </p>
        </div>
        <div className="relative z-1 flex gap-2 max-sm:w-full max-sm:pl-11">{buttons}</div>
      </div>
      {notice ? <div className="relative z-1">{notice}</div> : null}
    </li>
  );
}
