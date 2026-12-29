"use client";

import { reach } from "@/lib/reach";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { choices } from "@/components/app/choices";
import { SelectField } from "@/components/app/select-field";
import { PendingLabel } from "@/components/house/motion";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { LogoField } from "./logo-field";
import { updateSettingsAction } from "@/features/settings/actions";

type Values = { companyName: string; timezone: string; defaultAnnualAllowance: number; fallbackApproverId: string };
type Approver = { id: string; name: string };

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;
const dayCount = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

function From({ value, from, onChange, title, children }: { value: "next" | "this"; from: string; onChange: (value: "next" | "this") => void; title: string; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="radio" name="defaultFrom" value={value} checked={from === value} onChange={() => onChange(value)} aria-describedby={`from-${value}`} className="mt-0.5 size-4 flex-none" />
      <span>
        <span className="font-medium">{title}</span>
        <span id={`from-${value}`} className="block text-muted-foreground">{children}</span>
      </span>
    </label>
  );
}

export function SettingsForm({
  logo,
  version,
  defaults,
  timezones,
  approvers,
  allowance,
}: {
  logo: string | null;
  version: number;
  defaults: Values;
  timezones: string[];
  approvers: Approver[];
  /** This leave year, its default now, and how many people a new default would reach. */
  allowance: { year: number; now: number; reach: { all: number; this: number; next: number } };
}) {
  const router = useRouter();
  const report = useActionResult();
  const [values, setValues] = useState<Values>(defaults);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [stale, setStale] = useState<(Values & { version: number }) | null>(null);
  const [saving, setSaving] = useState(false);
  const [from, setFrom] = useState<"next" | "this">("next");
  const [formKey, setFormKey] = useState(0);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }));
  const error = (field: string) =>
    errors[field]?.[0] ? (
      <p role="alert" className="text-sm text-destructive">
        {errors[field]![0]}
      </p>
    ) : null;
  const { year, now, reach: reached } = allowance;
  const days = values.defaultAnnualAllowance;
  // A new number, or one that is saved but starts next year.
  const asks = days !== defaults.defaultAnnualAllowance || defaults.defaultAnnualAllowance !== now;
  // A zone saved under an older name stays in the list.
  const zones = timezones.includes(values.timezone) ? timezones : [values.timezone, ...timezones];
  const approverName = (id: string) => approvers.find((approver) => approver.id === id)?.name ?? id;

  return (
    <div key={`${version}-${formKey}`} data-panel="" className="flex flex-col gap-5 p-6">
      <LogoField name={defaults.companyName} logo={logo} />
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
          const result = await reach(updateSettingsAction({ version, ...values, defaultAnnualAllowance: Number(values.defaultAnnualAllowance), defaultFrom: from }));
          setSaving(false);
          report(result, {
            success: (saved) => (saved.allowance ? `Settings saved. ${people(saved.allowance.people)} ${saved.allowance.people === 1 ? "has" : "have"} ${dayCount(saved.allowance.days)} from ${saved.allowance.from}` : "Settings saved"),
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
            onSuccess: () => {
              setFrom("next");
              router.refresh();
            },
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
          {defaults.defaultAnnualAllowance !== now ? (
            <p className="text-sm text-muted-foreground">{dayCount(now)} in {year}, {dayCount(defaults.defaultAnnualAllowance)} from {year + 1}</p>
          ) : null}
          {asks ? (
            <fieldset className="mt-2 flex flex-col gap-3">
              <legend className="mb-2 text-sm font-medium">When does the new number count from?</legend>
              <From value="next" from={from} onChange={setFrom} title={`Next year, ${year + 1} (recommended)`}>
                {people(reached.next)} without an allowance of their own for {year + 1} {reached.next === 1 ? "gets" : "get"} {dayCount(days)}. Everyone keeps what they have in {year}.
              </From>
              <From value="this" from={from} onChange={setFrom} title={`This year, ${year}`}>
                {people(reached.this)} without an allowance of their own {reached.this === 1 ? "goes" : "go"} from {now} to {dayCount(days)} now. Nobody ends up below zero.
                {reached.all > reached.this ? ` ${people(reached.all - reached.this)} with leave or a number of their own for ${year} ${reached.all - reached.this === 1 ? "keeps" : "keep"} it.` : ""}
              </From>
            </fieldset>
          ) : null}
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
