"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { useView } from "@/components/app/view";
import { TreePalm } from "lucide-react";
import { PersonAvatar } from "@/components/app/person-avatar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Absence, CalendarView } from "@/features/calendar/queries";
import { barFill } from "@/features/calendar/segments";
import { formatDay, formatLeave } from "@/lib/dates/format";
import { isWeekend, weekday, type IsoDate } from "@/lib/dates/iso";
import { isWorkday } from "@/lib/dates/working-days";
import "@/components/app/leave-bars.css";

/** Rows drawn at first. People who are away come first, so the answer is always among them. */
const SHOWN = 100;

/** People down the side, days across, one bar for each leave. */
export function Timeline({ view, today, title }: { view: CalendarView; today: IsoDate; title: string }) {
  const [all, setAll] = useState(false);
  const holidays = new Map(view.holidays.map((holiday) => [holiday.date, holiday.name]));
  const people = all ? view.people : view.people.slice(0, SHOWN);
  const mark = (day: IsoDate, index: number) => ({
    "data-weekend": isWeekend(day) || undefined,
    "data-holiday": holidays.has(day) || undefined,
    "data-today": day === today || undefined,
    "data-week": (index > 0 && weekday(day) === 1) || undefined,
  });

  return (
    <>
      <div role="region" aria-label={`Leave from ${title}`} tabIndex={0} data-table-frame="" data-timeline="" style={{ "--days": view.days.length } as CSSProperties}>
        <table>
          <caption className="sr-only">Approved leave from {title}. One row for each person, one column for each day.</caption>
          <thead>
            <tr>
              <th scope="col">Person</th>
              {view.days.map((day, index) => (
                <th scope="col" key={day} {...mark(day, index)} aria-current={day === today ? "date" : undefined}>
                  <span aria-hidden="true">{formatDay(day).slice(0, 3)}</span>
                  <span aria-hidden="true" data-number="">
                    {Number(day.slice(8))}
                    {index === 0 || day.endsWith("-01") ? ` ${formatDay(day).split(" ")[2]}` : ""}
                  </span>
                  <span className="sr-only">{formatDay(day)}{day === today ? ", today" : ""}</span>
                  {holidays.has(day) ? <span data-holiday-name="" title={holidays.get(day)}>{holidays.get(day)}</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.id}>
                <th scope="row">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="max-sm:hidden"><PersonAvatar id={person.id} name={person.name} size="small" /></span>
                    <span className="min-w-0">
                      <Link href={`/directory/${person.id}`} scroll={false} prefetch={false} className="block truncate underline-offset-4 hover:underline" title={person.name}>{person.name}</Link>
                      {person.department ? <span className="block truncate text-xs leading-4 font-normal text-muted-foreground">{person.department}</span> : null}
                    </span>
                  </span>
                </th>
                {view.days.map((day, index) => {
                  // Two at most: a morning and an afternoon.
                  const away = person.absences.filter((item) => item.start <= day && item.end >= day);
                  const starting = away.filter((item) => index === 0 || item.start === day);
                  return (
                    <td key={day} {...mark(day, index)}>
                      {starting.map((absence) => <Bar key={`${absence.start}-${absence.startsAtNoon}`} name={person.name} absence={absence} counts={view.days.filter((item) => item >= day && item <= absence.end).map((item) => isWorkday(item, person.weekdays) && !holidays.has(item))} last={view.days.at(-1)!} first={day} />)}
                      {away.length > 0 && starting.length === 0 ? <span className="sr-only">On leave</span> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {people.length < view.people.length ? (
        <div className="flex items-center gap-3 pt-3 text-sm text-muted-foreground">
          Showing {people.length} of {view.people.length} people
          <Button type="button" variant="outline" onClick={() => setAll(true)}>Show all</Button>
        </div>
      ) : null}
    </>
  );
}

/** One leave across its days. An end outside the days shown stays open. */
function Bar({ name, absence, counts, first, last }: { name: string; absence: Absence; /** For each day shown, whether it is a working day. */ counts: boolean[]; first: IsoDate; last: IsoDate }) {
  const params = new URLSearchParams(useView().page.search);
  const dates = formatLeave({ ...absence, startDate: absence.start, endDate: absence.end });
  const days = `${absence.workingDays} working ${absence.workingDays === 1 ? "day" : "days"}`;
  const label = `${name}: on leave ${dates}, ${days}`;
  const [before, after] = [absence.start < first, absence.end > last];
  const halves = [!before && absence.startsAtNoon ? 0.5 : 0, !after && absence.endsAtNoon ? 0.5 : 0] as const;
  const look = {
    "data-leave": "",
    "data-before": before || undefined,
    "data-after": after || undefined,
    style: { "--span": counts.length, "--from": halves[0], "--to": halves[1], "--fill": barFill(counts, [before ? 0 : 3, after ? 0 : 3], halves) } as CSSProperties,
  };
  const inside = (
    <span aria-hidden="true">
      <TreePalm />
      <span data-words="">On leave</span>
      <span data-until="">· until {formatDay(absence.end).slice(4)}</span>
    </span>
  );
  if (absence.requestId) params.set("request", absence.requestId);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {absence.requestId ? (
          <Link href={`/calendar?${params}`} scroll={false} prefetch={false} {...look}>
            <span className="sr-only">{label}</span>
            {inside}
          </Link>
        ) : (
          <span role="img" aria-label={label} tabIndex={0} {...look}>{inside}</span>
        )}
      </TooltipTrigger>
      <TooltipContent sideOffset={4} className="text-left">
        <span className="block font-medium">{name}</span>
        {dates} · {days}
      </TooltipContent>
    </Tooltip>
  );
}
