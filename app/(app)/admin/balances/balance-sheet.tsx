"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BalanceBreakdown } from "@/components/balance-breakdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormSheet } from "@/components/app/form-sheet";
import { SheetBody } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { addAdjustmentAction, setEntitlementAction } from "@/features/balances/actions";
import type { BalanceView } from "@/features/balances/queries";

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

function EntitlementEditor({ balance }: { balance: BalanceView }) {
  const router = useRouter();
  const report = useActionResult();
  const [allowance, setAllowance] = useState(String(balance.allowance));
  const [opening, setOpening] = useState(String(balance.opening));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [stale, setStale] = useState<{ annualAllowance: number; openingBalance: number } | null>(null);
  return (
    <form
      className="flex flex-col gap-4 border-t border-(--edge) pt-5"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        setErrors({});
        const result = await reach(setEntitlementAction({
          staffId: balance.staffId,
          year: balance.year,
          version: balance.version ?? 1,
          annualAllowance: Number(allowance),
          openingBalance: Number(opening),
        }));
        report(result, {
          success: "Allowance saved",
          onFieldErrors: setErrors,
          onStale: () => {
            const current = !result.ok ? (result.details?.current as { annualAllowance: number; openingBalance: number } | undefined) : undefined;
            if (current) setStale(current);
          },
          onSuccess: () => router.refresh(),
        });
        if (!result.ok && result.code === "NEGATIVE_BALANCE") setErrors({ annualAllowance: [result.message] });
      }}
    >
      <h3 className="text-sm font-semibold">Allowance for {balance.year}</h3>
      {!balance.hasEntitlement ? <p className="text-sm text-muted-foreground">No allowance is stored yet. Saving creates one.</p> : null}
      {stale ? (
        <StaleSaveNotice
          values={[
            { label: "Allowance", value: String(stale.annualAllowance) },
            { label: "Opening balance", value: String(stale.openingBalance) },
          ]}
          onReload={() => router.refresh()}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="entitlement-allowance">Annual allowance</Label>
          <Input id="entitlement-allowance" type="number" step="0.5" min={0} max={366} value={allowance} onChange={(e) => setAllowance(e.target.value)} aria-invalid={!!errors.annualAllowance} />
          <FieldError message={errors.annualAllowance?.[0]} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="entitlement-opening">Opening balance</Label>
          <Input id="entitlement-opening" type="number" step="0.5" min={-366} max={366} value={opening} onChange={(e) => setOpening(e.target.value)} aria-invalid={!!errors.openingBalance} />
          <FieldError message={errors.openingBalance?.[0]} />
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="outline">
          Save allowance
        </Button>
      </div>
    </form>
  );
}

function AdjustmentForm({ balance }: { balance: BalanceView }) {
  const router = useRouter();
  const report = useActionResult();
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  return (
    <form
      className="flex flex-col gap-4 border-t border-(--edge) pt-5"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        setErrors({});
        const result = await reach(addAdjustmentAction({ staffId: balance.staffId, year: balance.year, deltaDays: Number(delta), reason }));
        report(result, {
          success: "Adjustment added",
          onFieldErrors: setErrors,
          onSuccess: () => {
            setDelta("");
            setReason("");
            router.refresh();
          },
        });
        if (!result.ok && result.code === "NEGATIVE_BALANCE") setErrors({ deltaDays: [result.message] });
      }}
    >
      <h3 className="text-sm font-semibold">Add adjustment</h3>
      <div className="flex flex-col gap-2">
        <Label htmlFor="adjustment-days">Days (negative to remove)</Label>
        <Input id="adjustment-days" type="number" step="0.5" value={delta} onChange={(e) => setDelta(e.target.value)} aria-invalid={!!errors.deltaDays} />
        <FieldError message={errors.deltaDays?.[0]} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="adjustment-reason">Reason</Label>
        <Textarea id="adjustment-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason} />
        <FieldError message={errors.reason?.[0]} />
      </div>
      <div className="flex justify-end">
        <Button type="submit">Add adjustment</Button>
      </div>
    </form>
  );
}

/** Side panel for one person: the balance and the rows behind it, the allowance editor and the adjustment form. */
export function BalanceSheet({ balance, name, closeHref }: { balance: BalanceView; name: string; closeHref: string }) {
  const router = useRouter();
  return (
    <FormSheet
      open
      onClose={() => router.push(closeHref, { scroll: false })}
      title={name}
      description={`Balance for ${balance.year}`}
      saved={`${balance.version}-${balance.available}-${balance.allowance}-${balance.opening}`}
    >
      <SheetBody className="flex flex-col gap-6">
        <BalanceBreakdown balance={balance} />
        <EntitlementEditor key={`${balance.version}-${balance.allowance}-${balance.opening}`} balance={balance} />
        <AdjustmentForm balance={balance} />
      </SheetBody>
    </FormSheet>
  );
}
