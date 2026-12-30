"use client";

import { useRef, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { searchable, type Choice } from "@/components/app/choices";
import { SearchSelect } from "@/components/app/search-select";
import { cn } from "@/lib/utils";

// The menu cannot hold an empty value, so "All" and "None" travel under this name.
const EMPTY = "empty-choice";

const Note = ({ text }: { text?: string }) => (text ? <span className="rounded-md bg-muted px-1.5 text-xs leading-5 text-foreground/80">{text}</span> : null);

/** Every list to choose from. People and long lists open with a search. Give it a `label`, or an `id` that a visible Label points to. */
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
  const chosen = options.find((option) => option.value === current);
  if (searchable(options)) {
    return (
      <>
        {name ? <input type="hidden" name={name} value={current} /> : null}
        <SearchSelect
          id={id}
          label={label}
          value={current}
          options={options}
          invalid={invalid}
          describedBy={describedBy}
          className={className}
          onPick={(picked) => {
            setOwn(picked);
            onChange?.(picked);
          }}
        />
      </>
    );
  }
  return (
    <>
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <Select
        value={current || EMPTY}
        onValueChange={(next) => {
          const picked = next === EMPTY ? "" : next;
          setOwn(picked);
          onChange?.(picked);
          // A drawer listens for this to know that closing would lose something.
          trigger.current?.dispatchEvent(new Event("input", { bubbles: true }));
        }}
      >
        <SelectTrigger ref={trigger} id={id} aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={cn("w-full min-w-0 rounded-lg bg-card max-md:h-11!", className)}>
          <SelectValue>
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{chosen?.label ?? "Choose"}</span>
              <Note text={chosen?.note} />
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="max-h-[min(22rem,var(--radix-select-content-available-height))]">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value || EMPTY} className="min-h-9 max-md:min-h-11">
              {option.label}
              <Note text={option.note} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}
