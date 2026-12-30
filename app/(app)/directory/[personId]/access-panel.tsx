"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Panel, PanelBody } from "@/components/app/panel";
import { Label } from "@/components/ui/label";
import { choices } from "@/components/app/choices";
import { SelectField } from "@/components/app/select-field";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { CopyLink } from "@/components/app/copy-link";
import { deactivateStaffAction, passwordLinkAction, reactivateStaffAction } from "@/features/staff/actions";
import { formatDates } from "@/components/balance-breakdown";
import type { OpenLeaveRow } from "@/features/leave/leaver";
import { KIND_LABELS } from "@/lib/leave-kinds";
import { NoManager, type Option } from "../person-form";

export function AccessPanel({
  userId,
  name,
  version,
  deactivated,
  canReset,
  openLeave,
  reports,
  managers,
  defaultManagerId,
}: {
  userId: string;
  name: string;
  version: number;
  deactivated: boolean;
  /** Email is off and they have a password, so HR passes on the link to choose a new one. */
  canReset: boolean;
  /** Waiting and planned leave, which deactivating closes, and leave that has begun, which stays. */
  openLeave: OpenLeaveRow[];
  reports: Option[];
  managers: Option[];
  defaultManagerId: string | null;
}) {
  const router = useRouter();
  const report = useActionResult();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initial = Object.fromEntries(
    reports.map((r) => [r.id, managers.some((m) => m.id === defaultManagerId) ? (defaultManagerId as string) : ""]),
  );
  const [replacements, setReplacements] = useState<Record<string, string>>(initial);

  if (deactivated) {
    return (
      <Panel title="Access">
        <PanelBody className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">{name} is deactivated and cannot sign in. Their history is kept.</p>
          <div>
            <ConfirmDialog
              destructive={false}
              trigger={<Button variant="outline">Reactivate</Button>}
              title={`Reactivate ${name}?`}
              description={`${name} can sign in again if they have a password; otherwise a new invitation is made for them. Leave that was closed stays closed.`}
              confirmLabel="Reactivate"
              pendingLabel="Reactivating…"
              onConfirm={async () => {
                const result = await reach(reactivateStaffAction({ userId, version }));
                report(result, { success: `${name} reactivated`, onSuccess: () => router.refresh() });
                if (result.ok && result.data.warning) toast.warning(result.data.warning);
              }}
            />
          </div>
        </PanelBody>
      </Panel>
    );
  }

  return (
    <Panel title="Access">
      <PanelBody className="flex flex-col gap-4">
        {canReset ? <ResetPassword userId={userId} name={name} /> : null}
        <p className="text-sm text-muted-foreground">Deactivating blocks sign-in at once and closes leave that has not started. Balances and history stay.</p>
        <div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="destructive">Deactivate</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Deactivate {name}?</DialogTitle>
                <DialogDescription>
                  {name} is signed out everywhere and cannot sign in again until reactivated.
                  {reports.length > 0 ? ` ${reports.length === 1 ? "1 person reports" : `${reports.length} people report`} to ${name}. Choose their new manager.` : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-4">
                <LeaveToClose name={name} rows={openLeave} />
                {reports.map((r) => (
                  <div key={r.id} className="flex flex-col gap-2">
                    <Label htmlFor={`manager-${r.id}`}>New manager for {r.name}</Label>
                    <SelectField id={`manager-${r.id}`} options={choices("No manager", managers)} describedBy={replacements[r.id] ? undefined : `no-manager-${r.id}`} value={replacements[r.id] ?? ""} onChange={(value) => setReplacements({ ...replacements, [r.id]: value })} />
                    {replacements[r.id] ? null : <NoManager id={`no-manager-${r.id}`} />}
                  </div>
                ))}
                <div className="flex flex-col gap-2">
                  <Label htmlFor="deactivate-reason">Reason</Label>
                  <Textarea id="deactivate-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-invalid={!!error} />
                  {error ? (
                    <p role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  ) : null}
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    const result = await reach(deactivateStaffAction({
                      userId,
                      version,
                      reason,
                      reassign: reports.map((r) => ({ reportId: r.id, newManagerId: replacements[r.id] || null })),
                    }));
                    setBusy(false);
                    report(result, {
                      success: result.ok && result.data.closedLeave ? `${name} deactivated and ${result.data.closedLeave === 1 ? "1 leave request" : `${result.data.closedLeave} leave requests`} closed` : `${name} deactivated`,
                      onFieldErrors: (errors) => setError(Object.values(errors)[0]?.[0] ?? "Check the form"),
                      onSuccess: () => {
                        setOpen(false);
                        router.refresh();
                      },
                    });
                    if (result.ok && result.data.warning) toast.warning(result.data.warning);
                    if (!result.ok && result.code !== "INVALID") setError(result.message);
                  }}
                >
                  <PendingLabel busy={busy} label={`Deactivate ${name}`} pending="Deactivating…" />
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </PanelBody>
    </Panel>
  );
}

/** HR never sees or types the password: they pass on a link, as the email would. */
function ResetPassword({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="text-sm text-muted-foreground">Email is not set up, so &quot;Forgot password?&quot; cannot help {name}. You can give them a link to choose a new password.</p>
      <div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline">Reset password</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset {name}&apos;s password?</DialogTitle>
              <DialogDescription>Copy the link and send it to {name} yourself. It works once, for 1 hour, and stops any link you copied before. Whoever has it can sign in as {name}.</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Their password stays the same until they choose a new one. Then they are signed out everywhere.</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <CopyLink get={() => passwordLinkAction({ userId })} name={name} field="Password link" main onCopied={() => setOpen(false)} />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
}

/** What happens to the leaver's leave, named before it happens. */
function LeaveToClose({ name, rows }: { name: string; rows: OpenLeaveRow[] }) {
  const [closing, staying] = [rows.filter((row) => !row.started), rows.filter((row) => row.started)];
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{name} has no open leave.</p>;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {closing.length > 0 ? (
        <>
          <p className="font-medium">{closing.length === 1 ? "This leave is closed" : `These ${closing.length} leave requests are closed`}</p>
          <ul className="max-h-44 overflow-y-auto rounded-lg border border-(--edge)" aria-label="Leave that is closed">
            {closing.map((row) => (
              <li key={row.id} className="flex flex-wrap justify-between gap-x-4 border-t border-(--edge) px-3 py-2 first:border-t-0">
                <span>{formatDates(row)}</span>
                <span className="text-muted-foreground">
                  {KIND_LABELS[row.kind]} · {row.status === "pending" ? "Waiting" : "Approved"}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {staying.map((row) => (
        <p key={row.id} className="text-muted-foreground">Leave on {formatDates(row)} has already started and stays as it is.</p>
      ))}
    </div>
  );
}
