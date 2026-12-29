"use client";

import { reach } from "@/lib/reach";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ConflictNotice, conflictMessage } from "@/components/app/conflict-notice";
import { Button } from "@/components/ui/button";
import { cancelAction, withdrawAction } from "@/features/approvals/actions";

export function RequestActions({
  requestId,
  version,
  dates,
  datesLabel,
  canEdit,
  canWithdraw,
  canCancel,
}: {
  requestId: string;
  version: number;
  dates: { start: string; end: string };
  datesLabel: string;
  canEdit: boolean;
  canWithdraw: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const [conflict, setConflict] = useState<string | null>(null);

  async function run(action: typeof withdrawAction, done: string) {
    const result = await reach(action({ requestId, version, dates }));
    if (result.ok) {
      toast.success(done);
      router.refresh();
    } else if (result.code === "CONFLICT" || result.code === "STALE") {
      setConflict(result.code === "CONFLICT" ? conflictMessage(result) : "This request changed");
    } else toast.error(result.message);
  }

  if (!canEdit && !canWithdraw && !canCancel && !conflict) return null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap justify-end gap-2">
        {canEdit ? (
          <Button asChild variant="outline">
            <Link href={`/leave/${requestId}/edit`}>Edit</Link>
          </Button>
        ) : null}
        {canWithdraw ? (
          <ConfirmDialog
            trigger={<Button variant="outline">Withdraw</Button>}
            title="Withdraw this request?"
            description={`Your request for ${datesLabel} will be withdrawn and its days returned to your balance.`}
            confirmLabel="Withdraw request"
            pendingLabel="Withdrawing…"
            onConfirm={() => run(withdrawAction, "Request withdrawn")}
          />
        ) : null}
        {canCancel ? (
          <ConfirmDialog
            trigger={<Button variant="outline">Cancel leave</Button>}
            title="Cancel this approved leave?"
            description={`Your approved leave for ${datesLabel} will be cancelled and its days returned to your balance.`}
            confirmLabel="Cancel leave"
            pendingLabel="Cancelling…"
            onConfirm={() => run(cancelAction, "Leave cancelled")}
          />
        ) : null}
      </div>
      {conflict ? <ConflictNotice message={conflict} onReload={() => { setConflict(null); router.refresh(); }} /> : null}
    </div>
  );
}
