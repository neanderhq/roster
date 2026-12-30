"use client";

import { reach } from "@/lib/reach";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useEmailOff } from "@/components/app/email-state";
import { useActionResult } from "@/components/app/use-action-result";
import { cancelAction } from "@/features/approvals/actions";

/** The menu of a row. HR cancels approved leave; a reason is required and is sent to the employee. */
export function CancelLeave({ requestId, version, person, dates }: { requestId: string; version: number; person: string; dates: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const report = useActionResult();
  const off = useEmailOff();

  async function submit() {
    if (busy) return;
    if (!reason.trim()) {
      setError("Give a reason for cancelling this leave");
      return;
    }
    setBusy(true);
    const result = await reach(cancelAction({ requestId, version, reason }));
    report(result, {
      success: `Cancelled ${person}'s leave`,
      onFieldErrors: (errors) => setError(errors.reason?.[0] ?? "Check the reason"),
      onSuccess: () => {
        setOpen(false);
        setReason("");
        router.refresh();
      },
    });
    setBusy(false);
  }

  return (
    <>
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={opener} variant="ghost" size="icon" className="-my-1" aria-label={`Actions for ${person}'s leave on ${dates}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem variant="destructive" onSelect={() => setOpen(true)}>Cancel leave</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Cancel {person}&apos;s leave?</DialogTitle>
          <DialogDescription>
            {dates}. The days return to their balance. {off ? `Email is not set up, so tell ${person} yourself.` : `${person} is told why by email.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`cancel-reason-${requestId}`}>Reason</Label>
          <Textarea
            id={`cancel-reason-${requestId}`}
            value={reason}
            maxLength={500}
            rows={4}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
            Keep leave
          </Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>
            <PendingLabel busy={busy} label="Cancel leave" pending="Cancelling…" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
