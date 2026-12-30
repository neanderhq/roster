"use client";

import Link from "next/link";
import { PersonAvatar } from "@/components/app/person-avatar";
import { formatDates } from "@/components/balance-breakdown";
import { Badge } from "@/components/ui/badge";
import { useDecision } from "./decision";
import { KIND_LABELS } from "@/lib/leave-kinds";
import type { QueueRow } from "@/features/approvals/queries";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function ApprovalCard({ row }: { row: QueueRow }) {
  const { buttons, notice } = useDecision(row);
  const dates = formatDates(row);

  return (
    <li className="border-t border-(--edge) first:border-t-0">
      <article aria-label={`Leave request from ${row.employeeName}`} className="flex flex-col gap-3 px-6 py-5">
        <div className="flex flex-wrap items-start gap-3">
          <PersonAvatar id={row.employeeId} name={row.employeeName} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <Link prefetch={false} scroll={false} href={`/directory/${row.employeeId}`} className="underline-offset-4 hover:underline">{row.employeeName}</Link>
              {row.revision > 1 ? <Badge variant="secondary">Changed</Badge> : null}
            </p>
            <p className="text-sm">
              <Link prefetch={false} href={`/leave/${row.id}`} className="font-medium underline-offset-4 hover:underline">
                {dates}
              </Link>{" "}
              · {plural(row.workingDays, "working day")} · {KIND_LABELS[row.kind]}
            </p>
            <p className="text-sm text-muted-foreground">{row.availableAfter === null ? "Not taken from the allowance" : `Balance after approval: ${plural(row.availableAfter, "day")}`}</p>
            <p className="text-sm text-muted-foreground">
              {row.teammatesOff.length > 0 ? `Also off: ${row.teammatesOff.join(", ")}` : "Nobody else on the team is off on these dates"}
            </p>
          </div>
          <div className="flex justify-end gap-2 max-sm:w-full">
            {buttons}
          </div>
        </div>
        {notice}
      </article>
    </li>
  );
}
