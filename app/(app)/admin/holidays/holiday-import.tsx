"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PendingLabel } from "@/components/house/motion";
import { CsvFile, ImportGroup } from "@/components/app/csv-file";
import { useActionResult } from "@/components/app/use-action-result";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addHolidaysBulkAction, previewHolidaysAction } from "@/features/holidays/actions";
import { MAX_TEXT, type DayOrder } from "@/features/holidays/parse";
import type { BulkPreview } from "@/features/holidays/service";
import { formatDay } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";
import { reach } from "@/lib/reach";

const holidays = (count: number) => `${count} ${count === 1 ? "holiday" : "holidays"}`;
const fullDate = (date: IsoDate) => `${formatDay(date)} ${date.slice(0, 4)}`;

export function HolidayImport({ year }: { year: number }) {
  const router = useRouter();
  const report = useActionResult();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<{ text: string; filename: string | null; order?: DayOrder; preview: BulkPreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);

  const startOver = () => {
    setChecked(null);
    setError(null);
  };

  async function check(list: string, filename: string | null, order?: DayOrder) {
    setBusy("check");
    setError(null);
    const result = await reach(previewHolidaysAction({ text: list, order }));
    setBusy(null);
    if (!result.ok) return setError(result.fieldErrors?.text?.[0] ?? result.message);
    const { added, renamed, errors, same } = result.data;
    if (added.length + renamed.length + errors.length + same === 0) return setError(filename ? "There are no holidays in this file." : "There are no holidays in this list.");
    setChecked({ text: list, filename, order, preview: result.data });
  }

  async function save() {
    if (!checked || busy) return;
    const { preview, order } = checked;
    setBusy("save");
    const result = await reach(addHolidaysBulkAction({ text: checked.text, order, expected: { added: preview.added.length, renamed: preview.renamed.length } }));
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      if (result.code === "CONFLICT") {
        await check(checked.text, checked.filename, order);
        setError(result.message);
      }
      return;
    }
    report(result, { success: ({ added, renamed }) => (added ? `${holidays(added)} added` : `${renamed} ${renamed === 1 ? "name" : "names"} changed`) });
    setOpen(false);
    if (result.data.year !== year) router.replace(`/admin/holidays?year=${result.data.year}`, { scroll: false });
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy === "save") return;
        setOpen(next);
        if (next) {
          setText("");
          startOver();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">Import</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import holidays</DialogTitle>
          <DialogDescription>
            {checked ? (checked.filename ?? "Your pasted list") : "Choose a CSV file with a date and a name on each row. You see what changes before anything is saved."}
          </DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
        {checked ? (
          <Preview preview={checked.preview} answer={(order) => void check(checked.text, checked.filename, order)} busy={busy !== null} />
        ) : (
          <div className="flex min-w-0 flex-col gap-5">
            <CsvFile
              template="/api/holidays/template"
              maxSize={MAX_TEXT}
              tooLarge="This file is too large. A list of holidays is at most 200 KB."
              disabled={busy !== null}
              checking={busy === "check" && !text}
              onText={(list, filename) => void check(list, filename)}
              onError={setError}
            />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="holiday-paste">Or paste a list</Label>
              <Textarea id="holiday-paste" rows={4} value={text} onChange={(event) => setText(event.target.value)} placeholder={`${year}-01-07 Christmas`} />
            </div>
          </div>
        )}
        <DialogFooter>
          {checked ? (
            <>
              <Button type="button" variant="outline" disabled={busy !== null} onClick={startOver}>Back</Button>
              <Button type="button" disabled={busy !== null || !canSave(checked.preview)} onClick={() => void save()}>
                <PendingLabel busy={busy === "save"} label={saveLabel(checked.preview)} pending="Saving…" />
              </Button>
            </>
          ) : (
            <Button type="button" disabled={busy !== null || !text.trim()} onClick={() => void check(text, null)}>
              <PendingLabel busy={busy === "check" && !!text} label="Preview" pending="Checking…" />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const canSave = ({ added, renamed, errors, ask }: BulkPreview) => !ask && errors.length === 0 && added.length + renamed.length > 0;

function saveLabel({ added, renamed, ask }: BulkPreview): string {
  if (ask) return "Add holidays";
  const names = `${renamed.length} ${renamed.length === 1 ? "name" : "names"}`;
  if (added.length === 0) return renamed.length ? `Change ${names}` : "Nothing to add";
  return `Add ${holidays(added.length)}${renamed.length ? `, change ${names}` : ""}`;
}

function Preview({ preview, answer, busy }: { preview: BulkPreview; answer: (order: DayOrder) => void; busy: boolean }) {
  const { added, renamed, same, errors, ask, recounted, withdrawn } = preview;
  if (ask) {
    return (
      <div role="group" aria-labelledby="day-order" className="flex flex-col gap-3 text-sm">
        <p id="day-order">In dates like {ask}, what comes first?</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => answer("day")}>Day first</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => answer("month")}>Month first</Button>
        </div>
      </div>
    );
  }
  const requests = (count: number) => `${count} ${count === 1 ? "request" : "requests"}`;
  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm">
      {errors.length > 0 ? (
        <ImportGroup title={`${errors.length} ${errors.length === 1 ? "row needs" : "rows need"} fixing`} note="Nothing is added until every row is right. Fix the list and choose it again." critical>
          {errors.map((error) => (
            <li key={error.line} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
              <span className="text-muted-foreground">Line {error.line}</span>
              <span className="break-words">{error.message}</span>
            </li>
          ))}
        </ImportGroup>
      ) : null}
      {added.length > 0 ? (
        <ImportGroup title={`${added.length} new`}>
          {added.map((row) => (
            <li key={row.date} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3">
              <span className="text-muted-foreground tabular-nums">{fullDate(row.date)}</span>
              <span className="break-words">{row.name}</span>
            </li>
          ))}
        </ImportGroup>
      ) : null}
      {renamed.length > 0 ? (
        <ImportGroup title={`${renamed.length} with a new name`}>
          {renamed.map((row) => (
            <li key={row.date} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3">
              <span className="text-muted-foreground tabular-nums">{fullDate(row.date)}</span>
              <span className="break-words"><span className="text-muted-foreground">{row.from} →</span> {row.name}</span>
            </li>
          ))}
        </ImportGroup>
      ) : null}
      {same > 0 ? <p className="text-muted-foreground">{same} already in the list, skipped.</p> : null}
      {errors.length === 0 && recounted + withdrawn > 0 ? (
        <div role="note" className="flex flex-col gap-1 rounded-lg bg-status-pending-bg px-4 py-3 text-status-pending-fg">
          {recounted > 0 ? <p>{requests(recounted)} will use fewer days.</p> : null}
          {withdrawn > 0 ? <p>{requests(withdrawn)} will be withdrawn, because every day becomes a holiday.</p> : null}
          <p>The people get an email.</p>
        </div>
      ) : null}
    </div>
  );
}
