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
import { deactivateStaffAction, reactivateStaffAction } from "@/features/staff/actions";
import type { Option } from "../person-form";

export function AccessPanel({
  userId,
  name,
  version,
  deactivated,
  reports,
  managers,
  defaultManagerId,
}: {
  userId: string;
  name: string;
  version: number;
  deactivated: boolean;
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
              description={`${name} can sign in again if they have a password; otherwise they get a new invitation.`}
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
        <p className="text-sm text-muted-foreground">Deactivating blocks sign-in at once. Requests, balances and history stay.</p>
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
                  {reports.length > 0 ? ` Choose who ${name}'s direct reports move to.` : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-4">
                {reports.map((r) => (
                  <div key={r.id} className="flex flex-col gap-2">
                    <Label htmlFor={`manager-${r.id}`}>New manager for {r.name}</Label>
                    <SelectField id={`manager-${r.id}`} options={choices("No manager (HR approves)", managers)} value={replacements[r.id] ?? ""} onChange={(value) => setReplacements({ ...replacements, [r.id]: value })} />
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
                      success: `${name} deactivated`,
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
