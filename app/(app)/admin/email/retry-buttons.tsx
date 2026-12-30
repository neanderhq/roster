"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { useActionResult } from "@/components/app/use-action-result";
import { retryAllFailedAction, retryEmailAction } from "@/features/email-admin/actions";

export function RetryNow({ id, recipient }: { id: string; recipient: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const report = useActionResult();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      aria-label={`Retry now: email to ${recipient}`}
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        const result = await reach(retryEmailAction({ id }));
        report(result, { success: (data) => (data.queued ? "Retrying now" : "Already on its way") });
        router.refresh();
        setBusy(false);
      }}
    >
      <PendingLabel busy={busy} label="Retry now" pending="Retrying…" />
    </Button>
  );
}

export function RetryAll({ count }: { count: number }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const report = useActionResult();
  if (count === 0 && !busy) return null;
  return (
    <Button
      disabled={busy}
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        const result = await reach(retryAllFailedAction({}));
        report(result, { success: (data) => `Retrying ${data.queued} ${data.queued === 1 ? "email" : "emails"}` });
        router.refresh();
        setBusy(false);
      }}
    >
      <PendingLabel busy={busy} label="Retry all failed" pending="Retrying…" />
    </Button>
  );
}
