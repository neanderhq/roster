"use client";

import { SelectField } from "@/components/app/select-field";
import { Label } from "@/components/ui/label";
import { kindChoices, type LeaveKind } from "@/lib/leave-kinds";

export type Halves = { startsAtNoon: boolean; endsAtNoon: boolean };
export const WHOLE_DAYS: Halves = { startsAtNoon: false, endsAtNoon: false };

/** One day cannot both start and end at midday, so that choice falls away when the dates become one day. */
export const fitHalves = (start: string, end: string, halves: Halves): Halves => (start === end && halves.startsAtNoon && halves.endsAtNoon ? WHOLE_DAYS : halves);

export function KindField({ id, value, onChange }: { id: string; value: LeaveKind; onChange: (kind: LeaveKind) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Kind of leave</Label>
      <SelectField id={id} options={kindChoices} value={value} onChange={(kind) => onChange(kind as LeaveKind)} />
    </div>
  );
}

/** Whole or half days: one list for a single day, one for each end of a longer leave. */
export function HalfDayFields({ id, start, end, value, onChange }: { id: string; start: string; end: string; value: Halves; onChange: (halves: Halves) => void }) {
  if (!start || !end) return null;
  if (start === end) {
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-part`}>Part of the day</Label>
        <SelectField
          id={`${id}-part`}
          options={[{ value: "whole", label: "Whole day" }, { value: "morning", label: "Morning" }, { value: "afternoon", label: "Afternoon" }]}
          value={value.startsAtNoon ? "afternoon" : value.endsAtNoon ? "morning" : "whole"}
          onChange={(part) => onChange({ startsAtNoon: part === "afternoon", endsAtNoon: part === "morning" })}
        />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-first`}>First day</Label>
        <SelectField id={`${id}-first`} options={[{ value: "whole", label: "Whole day" }, { value: "half", label: "From midday" }]} value={value.startsAtNoon ? "half" : "whole"} onChange={(part) => onChange({ ...value, startsAtNoon: part === "half" })} />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-last`}>Last day</Label>
        <SelectField id={`${id}-last`} options={[{ value: "whole", label: "Whole day" }, { value: "half", label: "Until midday" }]} value={value.endsAtNoon ? "half" : "whole"} onChange={(part) => onChange({ ...value, endsAtNoon: part === "half" })} />
      </div>
    </div>
  );
}
