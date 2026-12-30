"use client";

import type { CSSProperties } from "react";
import { TreePalm } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { barFill, leaveSegments, placeIn } from "@/features/calendar/segments";
import { formatDay, formatLeave } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";
import type { HalfDays } from "@/lib/dates/working-days";
import "./leave-bars.css";

export type OwnLeave = { id: string; start: IsoDate; end: IsoDate; startsAtNoon?: boolean; endsAtNoon?: boolean; status: "pending" | "approved" };

/**
 * One person's leave day by day, under the sentence that says the same in words. Screen readers
 * get the sentence, and only the names of holidays and other leave from here.
 */
export function LeaveDays({ start, end, holidays, weekdays, startsAtNoon, endsAtNoon, waiting = false, others = [] }: { start: string; end: string; holidays: Readonly<Record<string, string>>; /** The weekdays this person works. */ weekdays?: string; waiting?: boolean; others?: readonly OwnLeave[] } & HalfDays) {
  const view = leaveSegments(start as IsoDate, end as IsoDate, holidays, { weekdays, startsAtNoon, endsAtNoon });
  if (!view) return null;
  const { unit, segments } = view;
  const first = segments.findIndex((segment) => segment.inside);
  const last = segments.findLastIndex((segment) => segment.inside);
  const icon = segments.findIndex((segment) => segment.inside && segment.days > 0);
  // Days are wide enough to show a half; weeks and months are not.
  const half = `calc(50% / ${last - first + 1} + 1px)`;
  const halves = unit === "day" ? { ...(startsAtNoon ? { marginInlineStart: half } : {}), ...(endsAtNoon ? { marginInlineEnd: half } : {}) } : {};
  const at = (from: number, to = from) => ({ gridColumn: `${from + 1} / ${to + 2}` });

  return (
    <div data-leave-days="" data-unit={unit} data-waiting={waiting || undefined} style={{ "--count": segments.length } as CSSProperties}>
      {segments.map((segment, index) => (
        <span key={segment.start} aria-hidden="true" data-column="" data-weekend={segment.weekend || undefined} style={at(index)}>
          <span data-top="">{segment.top}</span>
          <span data-bottom="">{segment.bottom}</span>
        </span>
      ))}
      <span aria-hidden="true" data-bar="" style={{ ...at(first, last), ...halves, "--fill": barFill(segments.slice(first, last + 1).map((segment) => segment.days > 0), [3, 3], unit === "day" ? [startsAtNoon ? 0.5 : 0, endsAtNoon ? 0.5 : 0] : [0, 0]) } as CSSProperties} />
      {segments.map((segment, index) => {
        if (!segment.inside) return segment.holiday ? <Holiday key={segment.start} day={segment.start} name={segment.holiday} style={at(index)} /> : null;
        // On a half day the sign stands in the half that is taken.
        const side = unit !== "day" ? {} : index === first && startsAtNoon ? { paddingInlineStart: "50%" } : index === last && endsAtNoon ? { paddingInlineEnd: "50%" } : {};
        const look = { style: { ...at(index), ...side }, "data-piece": segment.days > 0 ? "counts" : "free" };
        if (segment.holiday) return <Holiday key={segment.start} day={segment.start} name={segment.holiday} {...look} />;
        return (
          <span key={segment.start} aria-hidden="true" {...look}>
            {unit === "day" ? index === icon ? <TreePalm /> : null : segment.days}
          </span>
        );
      })}
      {others.map((other) => {
        const place = placeIn(segments, other);
        if (!place) return null;
        const label = `Your other leave, ${formatLeave({ ...other, startDate: other.start, endDate: other.end })}${other.status === "pending" ? ", waiting for approval" : ""}`;
        return (
          <Tooltip key={other.id}>
            <TooltipTrigger asChild>
              <button type="button" aria-label={label} data-other={other.status} style={at(place.from, place.to)} />
            </TooltipTrigger>
            <TooltipContent sideOffset={4}>{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

function Holiday({ day, name, ...look }: { day: IsoDate; name: string; style: CSSProperties }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" data-holiday="" aria-label={`Holiday: ${name}, ${formatDay(day)}`} {...look} />
      </TooltipTrigger>
      <TooltipContent sideOffset={4}>
        <span className="block font-medium">{name}</span>
        {formatDay(day)}, not counted
      </TooltipContent>
    </Tooltip>
  );
}
