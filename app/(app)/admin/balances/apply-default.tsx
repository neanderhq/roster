"use client";

import { reach } from "@/lib/reach";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { applyDefaultAllowanceAction } from "@/features/balances/actions";

export function ApplyDefault({ year }: { year: number }) {
  const router = useRouter();
  const report = useActionResult();
  return (
    <ConfirmDialog
      trigger={<Button variant="outline">Apply default allowance</Button>}
      title={`Apply the default allowance for ${year}?`}
      description="Everyone active or invited who has no allowance for this year gets the company default. People who already have one are not changed."
      confirmLabel="Apply default allowance"
      destructive={false}
      onConfirm={async () => {
        report(await reach(applyDefaultAllowanceAction({ year })), {
          success: (data) => (data.created === 1 ? "1 allowance created" : `${data.created} allowances created`),
          onSuccess: () => router.refresh(),
        });
      }}
    />
  );
}
