"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import {
  addHolidayAction,
  addHolidaysBulkAction,
  deleteHolidayAction,
  previewHolidaysAction,
  updateHolidayAction,
} from "@/features/holidays/actions";
import type { BulkPreview } from "@/features/holidays/service";
import { weekday, type IsoDate } from "@/lib/dates/iso";

type Holiday = { id: string; date: string; name: string; version: number };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekdayName = (date: string) => WEEKDAYS[weekday(date as IsoDate)];

function Row({ holiday }: { holiday: Holiday }) {
  const router = useRouter();
  const report = useActionResult();
  const [date, setDate] = useState(holiday.date);
  const [name, setName] = useState(holiday.name);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState<Holiday | null>(null);
  const changed = date !== holiday.date || name.trim() !== holiday.name;
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-3">
      {stale ? (
        <StaleSaveNotice
          values={[
            { label: "Date", value: stale.date },
            { label: "Name", value: stale.name },
          ]}
          onReload={() => router.refresh()}
        />
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Label htmlFor={`date-${holiday.id}`} className="sr-only">
          Date of {holiday.name}
        </Label>
        <Input id={`date-${holiday.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} className="sm:w-44" aria-invalid={!!error} />
        <span className="w-24 text-sm text-muted-foreground">{weekdayName(date) ?? ""}</span>
        <Label htmlFor={`name-${holiday.id}`} className="sr-only">
          Name of {holiday.name}
        </Label>
        <Input id={`name-${holiday.id}`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="sm:max-w-xs" aria-invalid={!!error} />
        <div className="flex gap-2 sm:ml-auto">
          <Button
            variant="outline"
            disabled={!changed}
            onClick={async () => {
              setError(null);
              const result = await updateHolidayAction({ id: holiday.id, version: holiday.version, date, name });
              report(result, {
                success: "Holiday saved",
                onFieldErrors: (errors) => setError(Object.values(errors)[0]?.[0] ?? "Check the holiday"),
                onStale: () => {
                  const current = !result.ok ? (result.details?.current as Holiday | undefined) : undefined;
                  if (current) setStale({ ...holiday, ...current });
                },
                onSuccess: () => router.refresh(),
              });
              if (!result.ok && result.code === "DUPLICATE") setError(result.message);
            }}
          >
            Save
          </Button>
          <ConfirmDialog
            trigger={<Button variant="outline">Delete</Button>}
            title={`Delete ${holiday.name}?`}
            description="Removing a holiday can change existing requests."
            confirmLabel="Delete holiday"
            onConfirm={async () => {
              report(await deleteHolidayAction({ id: holiday.id }), { success: "Holiday deleted", onSuccess: () => router.refresh() });
            }}
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function PasteDialog({ year }: { year: number }) {
  const router = useRouter();
  const report = useActionResult();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const reset = () => {
    setText("");
    setPreview(null);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">Paste list</Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Paste holidays for {year}</DialogTitle>
          <DialogDescription>One holiday per line, as YYYY-MM-DD Name. Nothing is added until every line is valid.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Label htmlFor="holiday-paste">Holidays</Label>
          <Textarea
            id="holiday-paste"
            rows={8}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
            placeholder={`${year}-01-07 Christmas`}
          />
          {preview ? (
            <div className="flex flex-col gap-2 text-sm" aria-live="polite">
              {preview.errors.length > 0 ? (
                <ul className="flex flex-col gap-1 text-destructive" aria-label="Problems">
                  {preview.errors.map((error) => (
                    <li key={`${error.line}-${error.message}`}>
                      Line {error.line}: {error.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {preview.rows.length > 0 ? (
                <ul className="flex flex-col gap-1" aria-label="Preview">
                  {preview.rows.map((row) => (
                    <li key={row.line}>
                      {row.date} ({weekdayName(row.date)}) {row.name}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy || !text.trim()}
            onClick={async () => {
              setBusy(true);
              const result = await previewHolidaysAction({ text });
              setBusy(false);
              report(result, { onSuccess: setPreview });
            }}
          >
            Preview
          </Button>
          <Button
            disabled={busy || !preview || preview.errors.length > 0 || preview.rows.length === 0}
            onClick={async () => {
              setBusy(true);
              const result = await addHolidaysBulkAction({ text });
              setBusy(false);
              report(result, {
                success: (data) => `${data.added} holidays added`,
                onSuccess: () => {
                  setOpen(false);
                  reset();
                  router.refresh();
                },
              });
            }}
          >
            {preview && preview.rows.length > 0 ? `Add ${preview.rows.length} holidays` : "Add holidays"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HolidayManager({ year, years, holidays }: { year: number; years: number[]; holidays: Holiday[] }) {
  const router = useRouter();
  const report = useActionResult();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <nav aria-label="Year" className="flex flex-wrap gap-2">
        {years.map((value) => (
          <Link
            key={value}
            href={`/admin/holidays?year=${value}`}
            aria-current={value === year ? "page" : undefined}
            className={`rounded-md border px-3 py-1 text-sm ${value === year ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            {value}
          </Link>
        ))}
      </nav>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          const result = await addHolidayAction({ date, name });
          report(result, {
            success: "Holiday added",
            onFieldErrors: (errors) => setError(Object.values(errors)[0]?.[0] ?? "Check the holiday"),
            onSuccess: () => {
              setDate("");
              setName("");
              router.refresh();
            },
          });
          if (!result.ok && result.code === "DUPLICATE") setError(result.message);
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-holiday-date">Date</Label>
          <Input id="new-holiday-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="sm:w-44" aria-invalid={!!error} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-holiday-name">Name</Label>
          <Input id="new-holiday-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="sm:w-64" aria-invalid={!!error} />
        </div>
        <Button type="submit">Add holiday</Button>
        <PasteDialog year={year} />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </form>
      {holidays.length === 0 ? (
        <EmptyState title={`No holidays in ${year}`} description="Add a holiday, or paste a list." />
      ) : (
        <ul className="flex flex-col gap-2" aria-label={`Holidays in ${year}`}>
          {holidays.map((holiday) => (
            <Row key={`${holiday.id}-${holiday.version}`} holiday={holiday} />
          ))}
        </ul>
      )}
    </div>
  );
}
