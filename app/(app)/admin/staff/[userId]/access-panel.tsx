"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { deactivateStaffAction, reactivateStaffAction } from "@/features/staff/actions";
import type { Option } from "../staff-form";

const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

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
  const [choices, setChoices] = useState<Record<string, string>>(initial);

  if (deactivated) {
    return (
      <section aria-labelledby="access-heading" className="flex max-w-xl flex-col gap-3 rounded-xl border bg-card p-6">
        <h2 id="access-heading" className="text-base font-semibold">
          Access
        </h2>
        <p className="text-sm text-muted-foreground">{name} is deactivated and cannot sign in. Their history is kept.</p>
        <div>
          <ConfirmDialog
            destructive={false}
            trigger={<Button variant="outline">Reactivate</Button>}
            title={`Reactivate ${name}?`}
            description={`${name} can sign in again if they have a password; otherwise they get a new invitation.`}
            confirmLabel="Reactivate"
            onConfirm={async () => {
              const result = await reactivateStaffAction({ userId, version });
              report(result, { success: `${name} reactivated`, onSuccess: () => router.refresh() });
              if (result.ok && result.data.warning) toast.warning(result.data.warning);
            }}
          />
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="access-heading" className="flex max-w-xl flex-col gap-3 rounded-xl border bg-card p-6">
      <h2 id="access-heading" className="text-base font-semibold">
        Access
      </h2>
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
                <div key={r.id} className="flex flex-col gap-1">
                  <Label htmlFor={`manager-${r.id}`}>New manager for {r.name}</Label>
                  <select
                    id={`manager-${r.id}`}
                    className={selectClass}
                    value={choices[r.id] ?? ""}
                    onChange={(e) => setChoices({ ...choices, [r.id]: e.target.value })}
                  >
                    <option value="">No manager (HR approves)</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              <div className="flex flex-col gap-1">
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
                  const result = await deactivateStaffAction({
                    userId,
                    version,
                    reason,
                    reassign: reports.map((r) => ({ reportId: r.id, newManagerId: choices[r.id] || null })),
                  });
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
                Deactivate {name}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </section>
  );
}
