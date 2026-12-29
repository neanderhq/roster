"use client";

import { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDay } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";
import { cn } from "@/lib/utils";

const pad = (value: number) => String(value).padStart(2, "0");
const toDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const toIso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * Every date: a field that opens the app's own calendar. `label` is also its name for screen readers.
 * With `caption` the label is shown inside the field, for a row of filters.
 */
export function DateField({
  id,
  name,
  label,
  caption = false,
  clearable = false,
  value,
  onChange,
  min,
  max,
  start,
  holidays,
  invalid,
  className,
}: {
  id?: string;
  /** Also sends the day with a plain form, such as a download. */
  name?: string;
  label: string;
  caption?: boolean;
  clearable?: boolean;
  /** A day as YYYY-MM-DD, or an empty string. Leave it out to let the field keep its own. */
  value?: string;
  onChange?: (day: string) => void;
  min?: string;
  max?: string;
  /** The month to open on while no day is chosen. */
  start?: string;
  /** Given for leave: weekends and these days are shaded, because they are not counted. */
  holidays?: string[];
  invalid?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const current = value ?? own;
  const empty = caption ? "Any date" : "Choose a date";
  const shown = current ? `${formatDay(current as IsoDate)} ${current.slice(0, 4)}` : "";

  function choose(day: string) {
    setOwn(day);
    onChange?.(day);
    setOpen(false);
    trigger.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          id={id}
          type="button"
          data-slot="select-trigger"
          data-date={current}
          aria-label={`${label}: ${shown || empty}`}
          className={cn("flex h-9 w-full min-w-0 items-center justify-between gap-2 border border-input bg-card px-3 text-sm whitespace-nowrap outline-none transition-[border-color] max-md:h-11", invalid && "border-destructive", className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            {caption ? <span className="text-muted-foreground">{label}</span> : null}{" "}
            <span className={cn("truncate", !shown && "text-muted-foreground")}>{shown || empty}</span>
          </span>
          <CalendarDays aria-hidden="true" className="size-4 flex-none text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={label}
        // Start on the chosen day, or on the day the calendar offers, not on the arrow for the previous month.
        onOpenAutoFocus={(event) => {
          const calendar = event.currentTarget as HTMLElement;
          const day = calendar.querySelector<HTMLElement>("[aria-selected=true] button:not(:disabled)") ?? calendar.querySelector<HTMLElement>("td button[tabindex='0']:not(:disabled)");
          if (!day) return;
          event.preventDefault();
          day.focus();
        }}
        className="max-h-[var(--radix-popover-content-available-height)] w-auto max-w-[calc(100vw-1.5rem)] overflow-auto p-0"
      >
        <Calendar
          mode="single"
          selected={current ? toDate(current) : undefined}
          defaultMonth={current || start || min ? toDate(current || start || min || "") : undefined}
          disabled={(date) => (!!min && toIso(date) < min) || (!!max && toIso(date) > max)}
          modifiers={holidays ? { weekend: { dayOfWeek: [0, 6] }, holiday: holidays.map(toDate) } : undefined}
          modifiersClassNames={{ weekend: "bg-muted text-[#6b6b6b] dark:text-muted-foreground", holiday: "bg-status-pending-bg text-status-pending-fg" }}
          onSelect={(date) => choose(date ? toIso(date) : current)}
        />
        {holidays ? <p className="max-w-72 px-4 pb-3 text-xs text-muted-foreground">Grey days are weekends and amber days are company holidays. They are not counted.</p> : null}
        {clearable && current ? (
          <div className="border-t border-(--edge) p-2">
            <Button type="button" variant="ghost" className="w-full" onClick={() => choose("")}>
              Clear date
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
