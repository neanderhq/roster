"use client";

import { reach } from "@/lib/reach";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useProfileDrawer } from "./profile-drawer";
import { Panel, PanelBody } from "@/components/app/panel";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { removeInvitedAction, resendInviteAction, revokeInviteAction } from "@/features/staff/actions";

/** Someone who has not joined: how their invitation stands, and what HR can do about it. */
export function InvitePanel({ userId, name, version, state, expires }: { userId: string; name: string; version: number; state: "open" | "expired" | "cancelled"; /** The day the newest link stops or stopped working. */ expires: string | null }) {
  const router = useRouter();
  const report = useActionResult();
  const drawer = useProfileDrawer();
  const open = state === "open";
  const text = {
    open: `${name} has not accepted yet. The link works until ${expires}.`,
    expired: `The link stopped working on ${expires}. ${name} cannot join until you send a new one.`,
    cancelled: `The invitation was cancelled. ${name} cannot join until you send a new one.`,
  }[state];
  return (
    <Panel title="Invitation">
      <PanelBody className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{text}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              report(await reach(resendInviteAction({ userId })), { success: "A new invitation was sent", onSuccess: () => router.refresh() });
            }}
          >
            {open ? "Resend invitation" : "Send new invitation"}
          </Button>
          {open ? (
            <ConfirmDialog
              trigger={<Button variant="outline">Cancel invitation</Button>}
              title={`Cancel ${name}'s invitation?`}
              description={`The link they were sent stops working. ${name} cannot sign in until you invite them again.`}
              cancelLabel="Keep invitation"
              confirmLabel="Cancel invitation"
              pendingLabel="Cancelling…"
              onConfirm={async () => {
                report(await reach(revokeInviteAction({ userId })), { success: "Invitation cancelled", onSuccess: () => router.refresh() });
              }}
            />
          ) : null}
          <ConfirmDialog
            trigger={<Button variant="outline">Remove person</Button>}
            title={`Remove ${name}?`}
            description={`${name} disappears from the directory and their invitation stops working. This cannot be undone, but you can invite them again.`}
            confirmLabel={`Remove ${name}`}
            pendingLabel="Removing…"
            onConfirm={async () => {
              report(await reach(removeInvitedAction({ userId, version })), { success: `${name} removed`, onSuccess: () => (drawer ? drawer.finish() : router.replace("/directory")) });
            }}
          />
        </div>
      </PanelBody>
    </Panel>
  );
}
