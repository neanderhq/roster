"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConflictNotice, conflictMessage } from "@/components/app/conflict-notice";
import { formatRange } from "@/components/balance-breakdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { approveAction, rejectAction } from "@/features/approvals/actions";
import type { QueueRow } from "@/features/approvals/queries";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function ApprovalCard({ row }: { row: QueueRow }) {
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
    const result = await approveAction({ requestId: row.id, version: row.version });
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
    const result = await rejectAction({ requestId: row.id, version: row.version, note });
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

  return (
    <li>
      <article aria-label={`Leave request from ${row.employeeName}`} className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-start gap-3">
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium">
            {initials(row.employeeName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {row.employeeName}
              {row.revision > 1 ? <Badge variant="secondary">Changed</Badge> : null}
            </p>
            <p className="text-sm">
              <Link href={`/leave/${row.id}`} className="underline underline-offset-4">
                {dates}
              </Link>{" "}
              · {plural(row.workingDays, "working day")}
            </p>
            <p className="text-sm text-muted-foreground">Balance after approval: {plural(row.availableAfter, "day")}</p>
            <p className="text-sm text-muted-foreground">
              {row.teammatesOff.length > 0 ? `Also off: ${row.teammatesOff.join(", ")}` : "Nobody else on the team is off on these dates"}
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={approve} disabled={busy} aria-label={`Approve ${row.employeeName}'s leave`}>
              Approve
            </Button>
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
                    Reject request
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        {conflict ? <ConflictNotice message={conflict} onReload={() => { setConflict(null); router.refresh(); }} /> : null}
      </article>
    </li>
  );
}
