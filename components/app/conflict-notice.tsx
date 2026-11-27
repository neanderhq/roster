"use client";

import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/errors";

type Failure = Extract<Result<unknown>, { ok: false }>;

/** "Already approved by Mia at 10:42" from a CONFLICT result. */
export function conflictMessage(result: Failure): string {
  const details = (result.details ?? {}) as { status?: string; by?: string | null; at?: string };
  if (!details.status) return result.message;
  const at = details.at
    ? ` at ${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(details.at))}`
    : "";
  const by = details.by ? ` by ${details.by}` : "";
  return `Already ${details.status}${by}${at}`;
}

/** Shown when a decision lost to someone else's; reloading shows the current state. */
export function ConflictNotice({ message, onReload }: { message: string; onReload: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-pending-fg/40 bg-status-pending-bg p-3 text-sm text-status-pending-fg">
      <p className="font-medium">{message} — reload to see the current state.</p>
      <Button variant="outline" size="sm" onClick={onReload}>
        Reload
      </Button>
    </div>
  );
}
