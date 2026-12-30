"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { resendInviteAction } from "@/features/staff/actions";
import { reach } from "@/lib/reach";

export function SendAgain({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const report = useActionResult();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={busy}
      aria-label={`Send again to ${name}`}
      onClick={async () => {
        setBusy(true);
        const result = await reach(resendInviteAction({ userId }));
        setBusy(false);
        report(result, { success: `A new invitation was sent to ${name}`, onSuccess: () => router.refresh() });
      }}
    >
      <PendingLabel busy={busy} label="Send again" pending="Sending…" />
    </Button>
  );
}
