"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConflictNotice, conflictMessage } from "@/components/app/conflict-notice";
import { formatRange } from "@/components/balance-breakdown";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { approveAction, rejectAction } from "@/features/approvals/actions";
import type { QueueRow } from "@/features/approvals/queries";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export type Decidable = Pick<QueueRow, "id" | "version" | "employeeName" | "startDate" | "endDate" | "workingDays">;

/** Approve and Reject for one request, the same in the approvals list and on the request's own page. */
export function useDecision(row: Decidable, approveVariant: "default" | "outline" = "default") {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const dates = `${formatRange(row.startDate, row.endDate)} ${row.startDate.slice(0, 4)}`;

  function lost(result: { code: string; message: string; details?: Record<string, unknown> }) {
    // No refresh on CONFLICT/STALE: the request has left the queue, so a refresh would remove
    // this card and the notice with it. The notice's Reload button refreshes.
    if (result.code === "CONFLICT") setConflict(conflictMessage(result as Parameters<typeof conflictMessage>[0]));
    else if (result.code === "STALE") setConflict("This request changed");
    else {
      toast.error(result.message);
      router.refresh();
    }
  }

  async function approve() {
    if (busy) return;
    setBusy(true);
    const result = await reach(approveAction({ requestId: row.id, version: row.version }));
    if (result.ok) {
      toast.success(`Approved ${row.employeeName}'s leave`);
      router.refresh();
    } else lost(result);
    setBusy(false);
  }

  async function reject() {
    if (busy) return;
    if (!note.trim()) {
      setNoteError("Say why you are rejecting this request");
      return;
    }
    setBusy(true);
    const result = await reach(rejectAction({ requestId: row.id, version: row.version, note }));
    if (result.ok) {
      toast.success(`Rejected ${row.employeeName}'s leave`);
      setRejecting(false);
      router.refresh();
    } else if (result.code === "INVALID" && result.fieldErrors?.note) setNoteError(result.fieldErrors.note[0] ?? result.message);
    else {
      setRejecting(false);
      lost(result);
    }
    setBusy(false);
  }

  const buttons = (
    <>
      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogTrigger asChild>
          <Button variant="outline" disabled={busy} aria-label={`Reject ${row.employeeName}'s leave`}>
            Reject
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {row.employeeName}&apos;s leave?</DialogTitle>
            <DialogDescription>
              {dates} ({plural(row.workingDays, "working day")}). Your reason is visible to {row.employeeName} and HR.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`reason-${row.id}`}>Reason</Label>
            <Textarea
              id={`reason-${row.id}`}
              value={note}
              maxLength={500}
              rows={4}
              aria-invalid={noteError ? true : undefined}
              aria-describedby={noteError ? `reason-error-${row.id}` : undefined}
              onChange={(event) => {
                setNote(event.target.value);
                setNoteError(null);
              }}
            />
            {noteError ? (
              <p id={`reason-error-${row.id}`} role="alert" className="text-sm text-destructive">
                {noteError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={reject} disabled={busy}>
              <PendingLabel busy={busy} label="Reject request" pending="Rejecting…" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Button variant={approveVariant} onClick={approve} disabled={busy} aria-label={`Approve ${row.employeeName}'s leave`}>
        <PendingLabel busy={busy && !rejecting} label="Approve" pending="Approving…" />
      </Button>
    </>
  );
  const notice = conflict ? <ConflictNotice message={conflict} onReload={() => { setConflict(null); router.refresh(); }} /> : null;
  return { buttons, notice };
}

/** On the request's page, where the link in the approver's email leads. */
export function DecisionActions({ request }: { request: Decidable }) {
  const { buttons, notice } = useDecision(request);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap justify-end gap-2">{buttons}</div>
      {notice}
    </div>
  );
}
