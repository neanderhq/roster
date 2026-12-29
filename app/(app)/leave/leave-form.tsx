"use client";

import { reach } from "@/lib/reach";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PendingLabel } from "@/components/house/motion";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/app/date-field";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { editLeaveAction, previewLeaveAction, submitLeaveAction } from "@/features/leave/actions";
import type { LeavePreview } from "@/features/leave/service";
import { formatDay, formatLongRange } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";

const isIso = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

type Outcome = { state: "ok"; data: Extract<LeavePreview, { ok: true }> } | { state: "error"; message: string };
type Preview = { state: "idle" } | { state: "loading" } | Outcome;

const MESSAGES: Record<string, string> = { NO_WORKING_DAYS: "No working days in this range" };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function describe(data: Extract<LeavePreview, { ok: true }>, start: string, end: string): string {
  const parts = [`${plural(data.days, "working day")} · ${formatLongRange(start as IsoDate, end as IsoDate)}`];
  if (data.excludedHolidays.length > 0) {
    parts.push(`excluding ${plural(data.excludedHolidays.length, "holiday")} (${data.excludedHolidays.map((date) => formatDay(date)).join(", ")})`);
  }
  return parts.join(", ");
}

export function LeaveForm({
  today,
  holidays,
  request,
  drawer,
}: {
  today: string;
  holidays: string[];
  /** Present when editing: the request id and the version the form was loaded at. */
  request?: { id: string; version: number; startDate: string; endDate: string; note: string };
  /** Present in the drawer: the fields scroll, the buttons stay, and Cancel asks before losing anything. */
  drawer?: { close: () => void };
}) {
  const router = useRouter();
  const report = useActionResult();
  // One key per form mount: a double click or a retry cannot create a second request.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [start, setStart] = useState(request?.startDate ?? "");
  const [end, setEnd] = useState(request?.endDate ?? "");
  const [note, setNote] = useState(request?.note ?? "");
  const [version, setVersion] = useState(request?.version);
  // The outcome belongs to the dates it was computed for; any other dates show "Counting…".
  const [outcome, setOutcome] = useState<(Outcome & { key: string }) | null>(null);
  const key = `${start}|${end}`;
  const ready = isIso(start) && isIso(end);
  const preview: Preview = !ready ? { state: "idle" } : outcome?.key === key ? outcome : { state: "loading" };
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState<{ startDate: string; endDate: string; note: string | null; version: number; status: string } | null>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isIso(start) || !isIso(end)) return;
    const forKey = `${start}|${end}`;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await reach(previewLeaveAction({ startDate: start, endDate: end, requestId: request?.id }));
      if (cancelled) return;
      if (!result.ok) setOutcome({ key: forKey, state: "error", message: result.message });
      else if (!result.data.ok) setOutcome({ key: forKey, state: "error", message: MESSAGES[result.data.code] ?? result.data.message });
      else setOutcome({ key: forKey, state: "ok", data: result.data });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [start, end, request?.id]);

  const canSubmit = preview.state === "ok" && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFormError(null);
    const approver = preview.state === "ok" ? preview.data.approver : "your approver";
    const result = request
      ? await reach(editLeaveAction({ requestId: request.id, version, startDate: start, endDate: end, note }))
      : await reach(submitLeaveAction({ startDate: start, endDate: end, note, idempotencyKey }));
    const done = report(result, {
      success: request ? "Request updated. It needs approval again." : `Request sent to ${approver}`,
      onStale: () => {
        const current = !result.ok ? (result.details?.current as typeof stale) : null;
        if (current) setStale(current);
      },
      onSuccess: (data) => {
        // Pages kept in memory still show the request as it was.
        router.refresh();
        if (drawer) router.replace(`/leave/${data.id}`);
        else router.push(`/leave/${data.id}`);
      },
    });
    if (!done) {
      if (!result.ok && result.code !== "STALE") setFormError(MESSAGES[result.code] ?? result.message);
      submitting.current = false;
      setBusy(false);
    }
  }

  const fields = (
    <>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="start-date">Start date</Label>
          <DateField
            id="start-date"
            label="Start date"
            min={today}
            start={today}
            holidays={holidays}
            value={start}
            onChange={(day) => {
              setStart(day);
              if (!isIso(end) || day > end) setEnd(day);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="end-date">End date</Label>
          <DateField id="end-date" label="End date" min={start || today} start={start || today} holidays={holidays} value={end} onChange={setEnd} />
        </div>
      </div>
      <div role="status" aria-live="polite" className="min-h-16 rounded-lg border border-(--edge) px-4 py-3 text-sm">
        {preview.state === "idle" ? <p className="text-muted-foreground">Choose your dates to see how many working days this uses.</p> : null}
        {preview.state === "loading" ? <p className="text-muted-foreground">Counting…</p> : null}
        {preview.state === "ok" ? (
          <>
            <p className="font-medium">{describe(preview.data, start, end)}</p>
            <p className="text-muted-foreground">Balance after this request: {plural(preview.data.availableAfter, "day")}</p>
          </>
        ) : null}
        {preview.state === "error" ? <p className="font-medium text-destructive">{preview.message}</p> : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="note">Note (optional)</Label>
        <Textarea id="note" value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} aria-describedby="note-help" rows={4} />
        <p id="note-help" className="text-xs text-muted-foreground">
          Visible to you, your manager and HR
        </p>
      </div>

      {stale ? (
        <StaleSaveNotice
          values={[
            { label: "Dates", value: formatLongRange(stale.startDate as IsoDate, stale.endDate as IsoDate) },
            { label: "Status", value: stale.status },
          ]}
          onReload={() => {
            setStart(stale.startDate);
            setEnd(stale.endDate);
            setNote(stale.note ?? "");
            setVersion(stale.version);
            setStale(null);
          }}
        />
      ) : null}
      {formError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {formError}
        </p>
      ) : null}

    </>
  );
  const actions = (
    <>
      <Button type="button" variant="outline" onClick={drawer ? drawer.close : () => router.back()}>
        Cancel
      </Button>
      <Button type="submit" disabled={!canSubmit}>
        <PendingLabel busy={busy} label={request ? "Save changes" : "Submit request"} pending={request ? "Saving…" : "Sending…"} />
      </Button>
    </>
  );
  return drawer ? (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="flex flex-col gap-5">{fields}</SheetBody>
      <SheetFooter>{actions}</SheetFooter>
    </form>
  ) : (
    <form onSubmit={submit} noValidate data-panel="" className="flex max-w-2xl flex-col gap-5 p-6">
      {fields}
      <div className="flex justify-end gap-2">{actions}</div>
    </form>
  );
}
