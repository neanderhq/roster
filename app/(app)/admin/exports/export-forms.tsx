"use client";

import { useState } from "react";
import { choices, type Choice } from "@/components/app/choices";
import { DateField } from "@/components/app/date-field";
import { CheckOption } from "@/components/app/filters";
import { PeoplePicker, PickedPeople, type PickedPerson } from "@/components/app/people-picker";
import { SelectField } from "@/components/app/select-field";
import { Button } from "@/components/ui/button";
import { MAX_PEOPLE, REQUEST_STATUSES } from "@/features/reports/filter";

const size = "flex-1 basis-40 sm:w-auto sm:flex-none sm:basis-auto";
type Props = { people: PickedPerson[]; years: Choice[]; year: number };

/** Sends the chosen people with the download. Without the field, the file holds everyone. */
const Chosen = ({ ids }: { ids: string[] }) => (ids.length > 0 ? <input type="hidden" name="person" value={ids.join(",")} /> : null);

export function RequestsExport({ people, departments, years, year }: Props & { departments: { id: string; name: string }[] }) {
  const [ids, setIds] = useState<string[]>([]);
  return (
    <form method="get" action="/api/exports/requests" className="flex flex-col gap-3">
      <Chosen ids={ids} />
      <fieldset className="flex flex-wrap items-center gap-x-5">
        <legend className="sr-only">Status</legend>
        {REQUEST_STATUSES.map((status) => (
          <CheckOption key={status} name="status" value={status}>
            {status}
          </CheckOption>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <PeoplePicker people={people} value={ids} onChange={setIds} max={MAX_PEOPLE} className={size} />
        <SelectField name="dept" label="Department" options={choices("All departments", departments)} className={size} />
        <SelectField name="year" label="Leave year" defaultValue={String(year)} options={[{ value: "", label: "All years" }, ...years]} className={size} />
        <DateField name="from" label="From" caption clearable className={size} />
        <DateField name="to" label="To" caption clearable className={size} />
      </div>
      <PickedPeople people={people} value={ids} onChange={setIds} />
      <div>
        <Button type="submit" variant="outline">{ids.length ? `Download requests of ${ids.length} ${ids.length === 1 ? "employee" : "employees"}` : "Download requests"}</Button>
      </div>
    </form>
  );
}

export function BalancesExport({ people, years, year }: Props) {
  const [ids, setIds] = useState<string[]>([]);
  return (
    <form method="get" action="/api/exports/balances" className="flex flex-col gap-3">
      <Chosen ids={ids} />
      <div className="flex flex-wrap items-center gap-2">
        <PeoplePicker people={people} value={ids} onChange={setIds} max={MAX_PEOPLE} className={size} />
        <SelectField name="year" label="Leave year" defaultValue={String(year)} options={years} className={size} />
      </div>
      <PickedPeople people={people} value={ids} onChange={setIds} />
      <div>
        <Button type="submit" variant="outline">{ids.length ? `Download ${ids.length} ${ids.length === 1 ? "balance" : "balances"}` : "Download all balances"}</Button>
      </div>
    </form>
  );
}
