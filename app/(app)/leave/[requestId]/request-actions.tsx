"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ConflictNotice, conflictMessage } from "@/components/app/conflict-notice";
import { buttonVariants, Button } from "@/components/ui/button";
import { cancelAction, withdrawAction } from "@/features/approvals/actions";
import { cn } from "@/lib/utils";

export function RequestActions({
  requestId,
  version,
  datesLabel,
  canEdit,
  editNeedsApproval,
  canWithdraw,
  canCancel,
}: {
  requestId: string;
  version: number;
  datesLabel: string;
  canEdit: boolean;
  editNeedsApproval: boolean;
  canWithdraw: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const [conflict, setConflict] = useState<string | null>(null);

  async function run(action: typeof withdrawAction, done: string) {
    const result = await action({ requestId, version });
    if (result.ok) {
      toast.success(done);
      router.refresh();
    } else if (result.code === "CONFLICT" || result.code === "STALE") {
      setConflict(result.code === "CONFLICT" ? conflictMessage(result) : "This request changed");
    } else toast.error(result.message);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {canEdit ? (
          <Link href={`/leave/${requestId}/edit`} className={cn(buttonVariants({ variant: "outline" }))}>
            Edit{editNeedsApproval ? " (needs approval again)" : ""}
          </Link>
        ) : null}
        {canWithdraw ? (
          <ConfirmDialog
            trigger={<Button variant="outline">Withdraw</Button>}
            title="Withdraw this request?"
            description={`Your request for ${datesLabel} will be withdrawn and its days returned to your balance.`}
            confirmLabel="Withdraw request"
            onConfirm={() => run(withdrawAction, "Request withdrawn")}
          />
        ) : null}
        {canCancel ? (
          <ConfirmDialog
            trigger={<Button variant="outline">Cancel leave</Button>}
            title="Cancel this approved leave?"
            description={`Your approved leave for ${datesLabel} will be cancelled and its days returned to your balance.`}
            confirmLabel="Cancel leave"
            onConfirm={() => run(cancelAction, "Leave cancelled")}
          />
        ) : null}
      </div>
      {conflict ? <ConflictNotice message={conflict} onReload={() => { setConflict(null); router.refresh(); }} /> : null}
    </div>
  );
}
