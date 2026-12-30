"use client";

import { reach } from "@/lib/reach";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { choices, type NamedRow } from "@/components/app/choices";
import { SelectField } from "@/components/app/select-field";
import { PendingLabel } from "@/components/house/motion";
import { SettingRow, SettingRows } from "@/components/house/setting-row";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { LogoField } from "./logo-field";
import { updateSettingsAction } from "@/features/settings/actions";

type Values = { companyName: string; timezone: string; defaultAnnualAllowance: number; carryOverLimit: number; fallbackApproverId: string };
type Approver = NamedRow;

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
  const error = (name: string) => errors[name]?.[0];
  const invalid = (name: string) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  const { year, now, reach: reached } = allowance;
  const days = values.defaultAnnualAllowance;
  // A new number, or one that is saved but starts next year.
  const asks = days !== defaults.defaultAnnualAllowance || defaults.defaultAnnualAllowance !== now;
  // A zone saved under an older name stays in the list.
  const zones = timezones.includes(values.timezone) ? timezones : [values.timezone, ...timezones];
  const approverName = (id: string) => approvers.find((approver) => approver.id === id)?.name ?? id;

  return (
    <div key={`${version}-${formKey}`} data-panel="">
      {stale ? (
        <div className="border-b border-(--edge) p-6"><StaleSaveNotice
          values={[
            { label: "Company name", value: stale.companyName },
            { label: "Time zone", value: stale.timezone },
            { label: "Default allowance", value: String(stale.defaultAnnualAllowance) },
            { label: "Carry-over limit", value: String(stale.carryOverLimit) },
            { label: "Fallback approver", value: approverName(stale.fallbackApproverId) },
          ]}
          onReload={() => {
            setStale(null);
            setErrors({});
            setFormKey((key) => key + 1);
            router.refresh();
          }}
        /></div>
      ) : null}
      <SettingRows inset>
        <LogoField name={defaults.companyName} logo={logo} />
      </SettingRows>
      <SettingRows
        inset
        foot={
          <Button type="submit" formNoValidate disabled={saving}>
            <PendingLabel busy={saving} label="Save settings" pending="Saving…" />
          </Button>
        }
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
                  carryOverLimit: Number(current.carryOverLimit ?? 0),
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
        <SettingRow id="companyName" control="field" label="Company name" error={error("companyName")}>
          <Input id="companyName" {...invalid("companyName")} value={values.companyName} maxLength={80} onChange={(e) => set("companyName", e.target.value)} />
        </SettingRow>
        <SettingRow id="timezone" control="field" label="Time zone" help="Decides when a day starts." error={error("timezone")}>
          <SelectField id="timezone" label="Time zone" options={zones.map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }))} value={values.timezone} onChange={(value) => set("timezone", value)} invalid={!!errors.timezone} describedBy={errors.timezone ? "timezone-error" : undefined} />
        </SettingRow>
        <SettingRow
          id="defaultAnnualAllowance"
          control="field"
          label="Default annual allowance (days)"
          help={defaults.defaultAnnualAllowance !== now ? `${dayCount(now)} in ${year}, ${dayCount(defaults.defaultAnnualAllowance)} from ${year + 1}` : "For everyone without a number of their own."}
          error={error("defaultAnnualAllowance")}
        >
          <Input
            id="defaultAnnualAllowance"
            {...invalid("defaultAnnualAllowance")}
            type="number"
            min={0}
            max={366}
            value={values.defaultAnnualAllowance}
            onChange={(e) => set("defaultAnnualAllowance", e.target.value === "" ? 0 : Number(e.target.value))}
          />
        </SettingRow>
        {asks ? (
          <SettingRow id="defaultFrom" label="When does the new number count from?" control="wide">
            <div className="flex flex-col gap-3">
              <From value="next" from={from} onChange={setFrom} title={`Next year, ${year + 1} (recommended)`}>
                {people(reached.next)} without an allowance of their own for {year + 1} {reached.next === 1 ? "gets" : "get"} {dayCount(days)}. Everyone keeps what they have in {year}.
              </From>
              <From value="this" from={from} onChange={setFrom} title={`This year, ${year}`}>
                {people(reached.this)} without an allowance of their own {reached.this === 1 ? "goes" : "go"} from {now} to {dayCount(days)} now. Nobody ends up below zero.
                {reached.all > reached.this ? ` ${people(reached.all - reached.this)} with leave or a number of their own for ${year} ${reached.all - reached.this === 1 ? "keeps" : "keep"} it.` : ""}
              </From>
            </div>
          </SettingRow>
        ) : null}
        <SettingRow id="carryOverLimit" control="field" label="Days to carry over, at most" help="Unused days each person takes into the next year. HR starts it on the Balances page." error={error("carryOverLimit")}>
          <Input id="carryOverLimit" {...invalid("carryOverLimit")} type="number" min={0} max={366} step="0.5" value={values.carryOverLimit} onChange={(e) => set("carryOverLimit", e.target.value === "" ? 0 : Number(e.target.value))} />
        </SettingRow>
        <SettingRow id="fallbackApproverId" control="field" label="Fallback approver" help="Gets the requests of people who have no manager." error={error("fallbackApproverId")}>
          <SelectField id="fallbackApproverId" label="Fallback approver" options={choices("Choose an HR admin", approvers)} value={values.fallbackApproverId} onChange={(value) => set("fallbackApproverId", value)} invalid={!!errors.fallbackApproverId} describedBy={errors.fallbackApproverId ? "fallbackApproverId-error" : undefined} />
        </SettingRow>
      </SettingRows>
    </div>
  );
}
