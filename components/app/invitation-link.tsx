"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useEmailOff } from "@/components/app/email-state";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { invitationLinkAction } from "@/features/staff/actions";
import type { InvitationResult } from "@/features/staff/service";
import { reach } from "@/lib/reach";

/** Why no email arrived, in a sentence. */
export function useUnsent(delivery: InvitationResult["delivery"]) {
  const off = useEmailOff();
  if (off) return "Email is not set up, so no invitation was sent.";
  return delivery === "waiting" ? "The email did not go out yet. It is tried again automatically." : "No invitation email was sent.";
}

/** Copies the link someone needs to join. Where the browser does not let the page copy, the link shows in a field. */
export function CopyInvitationLink({ userId, name, main = false, named = false }: { userId: string; name: string; /** The one button that matters here. */ main?: boolean; /** One of several in a list. */ named?: boolean }) {
  const router = useRouter();
  const report = useActionResult();
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);

  async function copy() {
    setBusy(true);
    let link = "";
    const asked = reach(invitationLinkAction({ userId })).then((result) => {
      if (report(result) && result.ok) link = result.data.link;
      else router.refresh();
      return link;
    });
    try {
      // The browser is handed the promise: Safari only copies while the press still counts.
      const text = asked.then((value) => {
        if (!value) throw new Error("no link");
        return new Blob([value], { type: "text/plain" });
      });
      text.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      toast.success(`Link for ${name} copied`);
    } catch {
      setShown((await asked) || null);
    }
    setBusy(false);
  }

  return (
    <>
      <Button type="button" variant={main ? "default" : "outline"} disabled={busy} aria-label={named ? `Copy link for ${name}` : undefined} onClick={copy}>
        <PendingLabel busy={busy} label="Copy link" pending="Copying…" />
      </Button>
      <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link for {name}</DialogTitle>
            <DialogDescription>Your browser did not allow copying. Select the link and copy it yourself.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="invitation-link">Invitation link</Label>
            <Input id="invitation-link" readOnly value={shown ?? ""} onFocus={(event) => event.target.select()} />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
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
