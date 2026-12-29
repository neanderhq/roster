"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { PendingLabel } from "@/components/house/motion";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { updateSettingsAction } from "@/features/settings/actions";

type Values = { companyName: string; timezone: string; defaultAnnualAllowance: number; fallbackApproverId: string };
type Approver = { id: string; name: string };

export function SettingsForm({
  version,
  defaults,
  timezones,
  approvers,
}: {
  version: number;
  defaults: Values;
  timezones: string[];
  approvers: Approver[];
}) {
  const router = useRouter();
  const report = useActionResult();
  const [values, setValues] = useState<Values>(defaults);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [stale, setStale] = useState<(Values & { version: number }) | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }));
  const error = (field: string) =>
    errors[field]?.[0] ? (
      <p role="alert" className="text-sm text-destructive">
        {errors[field]![0]}
      </p>
    ) : null;
  const approverName = (id: string) => approvers.find((approver) => approver.id === id)?.name ?? id;

  return (
    <div key={`${version}-${formKey}`} data-panel="" className="flex max-w-2xl flex-col gap-5 p-6 max-sm:p-4">
      {stale ? (
        <StaleSaveNotice
          values={[
            { label: "Company name", value: stale.companyName },
            { label: "Time zone", value: stale.timezone },
            { label: "Default allowance", value: String(stale.defaultAnnualAllowance) },
            { label: "Fallback approver", value: approverName(stale.fallbackApproverId) },
          ]}
          onReload={() => {
            setStale(null);
            setErrors({});
            setFormKey((key) => key + 1);
            router.refresh();
          }}
        />
      ) : null}
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          setSaving(true);
          setErrors({});
          const result = await updateSettingsAction({ version, ...values, defaultAnnualAllowance: Number(values.defaultAnnualAllowance) });
          setSaving(false);
          report(result, {
            success: "Settings saved",
            onFieldErrors: setErrors,
            onStale: () => {
              const current = !result.ok ? (result.details?.current as Record<string, unknown> | undefined) : undefined;
              if (current) {
                setStale({
                  companyName: String(current.companyName ?? ""),
                  timezone: String(current.timezone ?? ""),
                  defaultAnnualAllowance: Number(current.defaultAnnualAllowance ?? 0),
                  fallbackApproverId: String(current.fallbackApproverId ?? ""),
                  version: Number(current.version),
                });
              }
            },
            onSuccess: () => router.refresh(),
          });
          if (!result.ok && result.code === "FALLBACK_APPROVER") setErrors({ fallbackApproverId: [result.message] });
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="companyName">Company name</Label>
          <Input id="companyName" value={values.companyName} maxLength={80} onChange={(e) => set("companyName", e.target.value)} aria-invalid={!!errors.companyName} />
          {error("companyName")}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="timezone">Time zone</Label>
          <Input id="timezone" list="timezone-list" value={values.timezone} onChange={(e) => set("timezone", e.target.value)} aria-invalid={!!errors.timezone} autoComplete="off" />
          <datalist id="timezone-list">
            {timezones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          {error("timezone")}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="defaultAnnualAllowance">Default annual allowance (days)</Label>
          <Input
            id="defaultAnnualAllowance"
            type="number"
            min={0}
            max={366}
            value={values.defaultAnnualAllowance}
            onChange={(e) => set("defaultAnnualAllowance", e.target.value === "" ? 0 : Number(e.target.value))}
            aria-invalid={!!errors.defaultAnnualAllowance}
          />
          {error("defaultAnnualAllowance")}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="fallbackApproverId">Fallback approver</Label>
          <NativeSelect id="fallbackApproverId" value={values.fallbackApproverId} onChange={(e) => set("fallbackApproverId", e.target.value)} aria-invalid={!!errors.fallbackApproverId}>
            <option value="">Choose an HR admin</option>
            {approvers.map((approver) => (
              <option key={approver.id} value={approver.id}>
                {approver.name}
              </option>
            ))}
          </NativeSelect>
          {error("fallbackApproverId")}
        </div>
        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            <PendingLabel busy={saving} label="Save settings" pending="Saving…" />
          </Button>
        </div>
      </form>
    </div>
  );
}
