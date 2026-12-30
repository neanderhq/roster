"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useEmailOff } from "@/components/app/email-state";
import { InvitationNotSent } from "@/components/app/invitation-link";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { resendInviteAction } from "@/features/staff/actions";
import type { InvitationResult } from "@/features/staff/service";
import { reach } from "@/lib/reach";

export function SendAgain({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const report = useActionResult();
  const off = useEmailOff();
  const [unsent, setUnsent] = useState<InvitationResult | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
    <Button
      type="button"
      variant="outline"
      disabled={busy}
      aria-label={off ? `Make a new link for ${name}` : `Send again to ${name}`}
      onClick={async () => {
        setBusy(true);
        const result = await reach(resendInviteAction({ userId }));
        setBusy(false);
        report(result, {
          success: (invited) => (invited.delivery === "sent" ? `A new invitation was sent to ${name}` : ""),
          onSuccess: (invited) => {
            if (invited.delivery !== "sent") setUnsent(invited);
            router.refresh();
          },
        });
      }}
    >
      <PendingLabel busy={busy} label={off ? "New link" : "Send again"} pending={off ? "Making…" : "Sending…"} />
    </Button>
    <InvitationNotSent invited={unsent} onClose={() => setUnsent(null)} />
    </>
  );
}
