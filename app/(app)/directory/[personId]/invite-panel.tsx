"use client";

import { reach } from "@/lib/reach";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody } from "@/components/app/panel";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { resendInviteAction, revokeInviteAction } from "@/features/staff/actions";

export function InvitePanel({ userId, name, expires }: { userId: string; name: string; expires: string | null }) {
  const router = useRouter();
  const report = useActionResult();
  return (
    <Panel title="Invitation">
      <PanelBody className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {expires ? `${name} has not accepted yet. The link expires ${expires}.` : `${name} has no open invitation. Send a new one.`}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              report(await reach(resendInviteAction({ userId })), { success: "A new invitation was sent", onSuccess: () => router.refresh() });
            }}
          >
            {expires ? "Resend invitation" : "Send invitation"}
          </Button>
          {expires ? (
            <ConfirmDialog
              trigger={<Button variant="outline">Revoke</Button>}
              title={`Revoke ${name}'s invitation?`}
              description={`The link they were sent stops working. ${name} cannot sign in until you invite them again.`}
              confirmLabel="Revoke invitation"
              pendingLabel="Revoking…"
              onConfirm={async () => {
                report(await reach(revokeInviteAction({ userId })), { success: "Invitation revoked", onSuccess: () => router.refresh() });
              }}
            />
          ) : null}
        </div>
      </PanelBody>
    </Panel>
  );
}
