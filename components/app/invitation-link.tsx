"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CopyLink } from "@/components/app/copy-link";
import { useEmailOff } from "@/components/app/email-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { invitationLinkAction } from "@/features/staff/actions";
import type { InvitationResult } from "@/features/staff/service";

/** Why no email arrived, in a sentence. */
export function useUnsent(delivery: InvitationResult["delivery"]) {
  const off = useEmailOff();
  if (off) return "Email is not set up, so no invitation was sent.";
  return delivery === "waiting" ? "The email did not go out yet. It is tried again automatically." : "No invitation email was sent.";
}

/** The link someone needs to join. */
export function CopyInvitationLink({ userId, name, main, named = false }: { userId: string; name: string; main?: boolean; /** One of several in a list. */ named?: boolean }) {
  const router = useRouter();
  return <CopyLink get={() => invitationLinkAction({ userId })} name={name} field="Invitation link" main={main} label={named ? `Copy link for ${name}` : undefined} onRefused={() => router.refresh()} />;
}

/** Shown after inviting when no email went out, so nobody believes the person has heard from the app. */
export function InvitationNotSent({ invited, onClose }: { invited: InvitationResult | null; onClose: () => void }) {
  // What it said stays while the window closes.
  const [last, setLast] = useState(invited);
  if (invited && invited !== last) setLast(invited);
  const why = useUnsent(last?.delivery ?? "unsent");
  return (
    <Dialog open={invited !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send {last?.name} their link</DialogTitle>
          <DialogDescription>{why} Copy the link and send it to {last?.name} yourself. It works for 7 days, and whoever has it can join as {last?.name}.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
          {last ? <CopyInvitationLink userId={last.staffId} name={last.name} main /> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
