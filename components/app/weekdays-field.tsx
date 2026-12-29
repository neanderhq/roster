"use client";

import { WEEKDAY_NAMES } from "@/lib/dates/format";

/** The days of the week someone works, as buttons that stay pressed. */
export function WeekdaysField({ label, value, onChange, describedBy, invalid }: { label: string; value: string; onChange: (weekdays: string) => void; describedBy?: string; invalid?: boolean }) {
  return (
    <div role="group" aria-label={label} aria-describedby={describedBy} className="grid grid-cols-7 gap-1.5">
      {WEEKDAY_NAMES.map((name, index) => {
        const day = String(index + 1);
        const on = value.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            data-invalid={invalid || undefined}
            onClick={() => onChange([...(on ? value.replace(day, "") : value + day)].sort().join(""))}
            className="h-9 min-w-0 cursor-pointer rounded-md border border-input text-sm transition-colors hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium data-invalid:border-destructive max-sm:h-11"
          >
            <span aria-hidden="true">{name.slice(0, 3)}</span>
            <span className="sr-only">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
