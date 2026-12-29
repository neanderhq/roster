"use client";

import { useRef, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type Choice = { value: string; label: string };

// The menu cannot hold an empty value, so "All" and "None" travel under this name.
const EMPTY = "empty-choice";

/** Every list to choose from. Give it a `label`, or an `id` that a visible Label points to. */
export function SelectField({
  id,
  name,
  label,
  value,
  defaultValue = "",
  onChange,
  options,
  invalid,
  describedBy,
  className,
}: {
  id?: string;
  /** Also sends the choice with a plain form, such as a download. */
  name?: string;
  label?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: readonly Choice[];
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const [own, setOwn] = useState(defaultValue);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = value ?? own;
  return (
    <>
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <Select
        value={current || EMPTY}
        onValueChange={(next) => {
          const chosen = next === EMPTY ? "" : next;
          setOwn(chosen);
          onChange?.(chosen);
          // A drawer listens for this to know that closing would lose something.
          trigger.current?.dispatchEvent(new Event("input", { bubbles: true }));
        }}
      >
        <SelectTrigger ref={trigger} id={id} aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={cn("w-full min-w-0 rounded-lg bg-card max-md:h-11!", className)}>
          <SelectValue>
            <span className="truncate">{options.find((option) => option.value === current)?.label ?? "Choose"}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="max-h-[min(22rem,var(--radix-select-content-available-height))]">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value || EMPTY} className="min-h-9 max-md:min-h-11">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}

/** Records as choices, after the empty one. */
export const choices = (empty: string, rows: ReadonlyArray<{ id: string; name: string }>): Choice[] => [{ value: "", label: empty }, ...rows.map((row) => ({ value: row.id, label: row.name }))];
