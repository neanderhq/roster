"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { choices } from "@/components/app/choices";
import { SelectField } from "@/components/app/select-field";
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
  // A zone saved under an older name stays in the list.
  const zones = timezones.includes(values.timezone) ? timezones : [values.timezone, ...timezones];
  const approverName = (id: string) => approvers.find((approver) => approver.id === id)?.name ?? id;

  return (
    <div key={`${version}-${formKey}`} data-panel="" className="flex max-w-2xl flex-col gap-5 p-6">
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
          const result = await reach(updateSettingsAction({ version, ...values, defaultAnnualAllowance: Number(values.defaultAnnualAllowance) }));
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
          <SelectField id="timezone" options={zones.map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }))} value={values.timezone} onChange={(value) => set("timezone", value)} invalid={!!errors.timezone} />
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
          <SelectField id="fallbackApproverId" options={choices("Choose an HR admin", approvers)} value={values.fallbackApproverId} onChange={(value) => set("fallbackApproverId", value)} invalid={!!errors.fallbackApproverId} />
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
