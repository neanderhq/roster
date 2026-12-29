"use client";

import { useRef, useState, type SyntheticEvent } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { PendingLabel } from "@/components/house/motion";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { DateField } from "@/components/app/date-field";
import { FilterYear } from "@/components/app/filters";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addHolidayAction, deleteHolidayAction, updateHolidayAction } from "@/features/holidays/actions";
import { formatDay } from "@/lib/dates/format";
import { weekday, type IsoDate } from "@/lib/dates/iso";
import { reach } from "@/lib/reach";
import { HolidayImport } from "./holiday-import";

type Holiday = { id: string; date: string; name: string; version: number };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayAndMonth = (date: string) => formatDay(date as IsoDate).slice(4);

export function HolidayManager({ year, years, currentYear, holidays }: { year: number; years: number[]; currentYear: number; holidays: Holiday[] }) {
  const router = useRouter();
  const report = useActionResult();
  const opener = useRef<HTMLElement>(null);
  const [form, setForm] = useState<{ open: boolean; holiday: Holiday | null; count: number }>({ open: false, holiday: null, count: 0 });
  const edit = (holiday: Holiday | null) => setForm(({ count }) => ({ open: true, holiday, count: count + 1 }));
  const [deleting, setDeleting] = useState<Holiday | null>(null);
  // The question keeps its name while it closes.
  const [shown, setShown] = useState<Holiday | null>(null);
  // A menu opened with the mouse never gives its button the focus, so note the press as well.
  const remember = (event: SyntheticEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
  };
  const giveBack = (event: Event) => {
    event.preventDefault();
    if (opener.current?.isConnected) opener.current.focus();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterYear years={years} current={currentYear} />
        <div className="flex gap-2">
          <HolidayImport year={year} />
          <Button
            onClick={(event) => {
              opener.current = event.currentTarget;
              edit(null);
            }}
          >
            Add holiday
          </Button>
        </div>
      </div>
      <div data-panel="">
        {holidays.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">No holidays in {year}. Add one, or import a list.</p>
        ) : (
          <ul data-panel-list="" aria-label={`Holidays in ${year}`} className="[&>li:first-child]:border-t-0">
            {holidays.map((holiday) => (
              <li key={holiday.id}>
                <span className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-[5rem_7rem_minmax(0,1fr)]">
                  <span className="tabular-nums max-sm:order-2 max-sm:text-xs max-sm:text-muted-foreground">
                    {dayAndMonth(holiday.date)}
                    <span className="sm:hidden">, {WEEKDAYS[weekday(holiday.date as IsoDate)]}</span>
                  </span>
                  <span className="text-muted-foreground max-sm:hidden">{WEEKDAYS[weekday(holiday.date as IsoDate)]}</span>
                  <span className="font-medium break-words">{holiday.name}</span>
                </span>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label={`Actions for ${holiday.name}`} onPointerDown={remember} onFocus={remember}>
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => edit(holiday)}>Edit</DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => {
                        setShown(holiday);
                        setDeleting(holiday);
                      }}
                    >
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        )}
      </div>

      <HolidayDialog key={form.count} open={form.open} holiday={form.holiday} year={year} lastYear={currentYear + 1} onClose={() => setForm((now) => ({ ...now, open: false }))} onCloseAutoFocus={giveBack} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? undefined : setDeleting(null))}
        onCloseAutoFocus={giveBack}
        title={`Delete ${shown?.name ?? "holiday"}?`}
        description="Leave requests on this day are counted again, and can use one day more."
        confirmLabel="Delete holiday"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          if (deleting) report(await reach(deleteHolidayAction({ id: deleting.id })), { success: "Holiday deleted", onSuccess: () => router.refresh() });
        }}
      />
    </div>
  );
}

/** A date and a name: the same small window for a new holiday and an existing one. */
function HolidayDialog({ open, holiday, year, lastYear, onClose, onCloseAutoFocus }: { open: boolean; holiday: Holiday | null; year: number; lastYear: number; onClose: () => void; onCloseAutoFocus: (event: Event) => void }) {
  const router = useRouter();
  const report = useActionResult();
  const [base, setBase] = useState(holiday);
  const [date, setDate] = useState(holiday?.date ?? "");
  const [name, setName] = useState(holiday?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState<Holiday | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = date !== (base?.date ?? "") || name.trim() !== (base?.name ?? "");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = base ? await reach(updateHolidayAction({ id: base.id, version: base.version, date, name })) : await reach(addHolidayAction({ date, name }));
    setBusy(false);
    report<unknown>(result, {
      success: base ? "Holiday saved" : "Holiday added",
      onFieldErrors: (errors) => setError(Object.values(errors)[0]?.[0] ?? "Check the holiday"),
      onStale: () => {
        const current = !result.ok ? (result.details?.current as Omit<Holiday, "id"> | undefined) : undefined;
        if (current && base) setStale({ id: base.id, ...current });
      },
      onSuccess: () => {
        onClose();
        if (date.slice(0, 4) !== String(year)) router.replace(`/admin/holidays?year=${date.slice(0, 4)}`, { scroll: false });
        router.refresh();
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={save} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{holiday ? "Edit holiday" : "Add holiday"}</DialogTitle>
            <DialogDescription>Leave requests on this day are counted again.</DialogDescription>
          </DialogHeader>
          {stale ? (
            <StaleSaveNotice
              values={[{ label: "Date", value: stale.date }, { label: "Name", value: stale.name }]}
              onReload={() => {
                setBase(stale);
                setDate(stale.date);
                setName(stale.name);
                setStale(null);
              }}
              onKeep={() => {
                setBase(stale);
                setStale(null);
              }}
            />
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="holiday-date">Date</Label>
            <DateField id="holiday-date" label="Date" start={`${year}-01-01`} max={`${lastYear}-12-31`} value={date} onChange={setDate} invalid={!!error} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="holiday-name">Name</Label>
            <Input id="holiday-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} aria-invalid={!!error} />
          </div>
          {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !date || !name.trim() || !changed}>
              <PendingLabel busy={busy} label={holiday ? "Save changes" : "Add holiday"} pending="Saving…" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
