"use client";

import { useState } from "react";
import { CopyInvitationLink, InvitationNotSent, useUnsent } from "@/components/app/invitation-link";
import { useEmailOff } from "@/components/app/email-state";
import type { InvitationResult } from "@/features/staff/service";
import { reach } from "@/lib/reach";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useProfileDrawer } from "./profile-drawer";
import { Panel, PanelBody } from "@/components/app/panel";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { removeInvitedAction, resendInviteAction, revokeInviteAction } from "@/features/staff/actions";

/** Someone who has not joined: how their invitation stands, and what HR can do about it. */
export function InvitePanel({ userId, name, version, state, delivery, expires }: { userId: string; name: string; version: number; state: "open" | "expired" | "cancelled"; /** Whether the email with the newest link went out. */ delivery: InvitationResult["delivery"]; /** The day the newest link stops or stopped working. */ expires: string | null }) {
  const router = useRouter();
  const report = useActionResult();
  const drawer = useProfileDrawer();
  const open = state === "open";
  const off = useEmailOff();
  const why = useUnsent(delivery);
  const [unsent, setUnsent] = useState<InvitationResult | null>(null);
  const text = {
    open: delivery === "sent" ? `${name} has not accepted yet. The link works until ${expires}.` : `${why} Copy the link and send it to ${name} yourself. It works until ${expires}.`,
    expired: `The link stopped working on ${expires}. ${name} cannot join until you make a new one.`,
    cancelled: `The invitation was cancelled. ${name} cannot join until you make a new one.`,
  }[state];
  return (
    <Panel title="Invitation">
      <PanelBody className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{text}</p>
        <div className="flex flex-wrap gap-2">
          {open && delivery !== "sent" ? <CopyInvitationLink userId={userId} name={name} /> : null}
          <Button
            variant="outline"
            onClick={async () => {
              report(await reach(resendInviteAction({ userId })), {
                success: (invited) => (invited.delivery === "sent" ? "A new invitation was sent" : ""),
                onSuccess: (invited) => {
                  if (invited.delivery !== "sent") setUnsent(invited);
                  router.refresh();
                },
              });
            }}
          >
            {off ? "Make a new link" : open ? "Resend invitation" : "Send new invitation"}
          </Button>
          {open ? (
            <ConfirmDialog
              trigger={<Button variant="outline">Cancel invitation</Button>}
              title={`Cancel ${name}'s invitation?`}
              description={`Their link stops working. ${name} cannot sign in until you invite them again.`}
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
        <InvitationNotSent invited={unsent} onClose={() => setUnsent(null)} />
      </PanelBody>
    </Panel>
  );
}
