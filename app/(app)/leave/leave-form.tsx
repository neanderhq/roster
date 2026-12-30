"use client";

import { reach } from "@/lib/reach";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PendingLabel } from "@/components/house/motion";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { Button } from "@/components/ui/button";
import { fitHalves, HalfDayFields, KindField, WHOLE_DAYS, type Halves } from "@/components/app/leave-kind-fields";
import { DateField } from "@/components/app/date-field";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { editLeaveAction, previewLeaveAction, submitLeaveAction } from "@/features/leave/actions";
import type { LeavePreview } from "@/features/leave/service";
import { LeaveDays, type OwnLeave } from "@/components/app/leave-days";
import { leaveYear } from "@/lib/dates/leave-year";
import { countWorkingDays } from "@/lib/dates/working-days";
import { KIND_LABELS, usesAllowance, type LeaveKind } from "@/lib/leave-kinds";
import { formatDay, formatLeave } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";

const isIso = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

type Outcome = { state: "ok"; data: Extract<LeavePreview, { ok: true }> } | { state: "error"; message: string; code?: string };
type Preview = { state: "idle" } | { state: "loading" } | Outcome;

const MESSAGES: Record<string, string> = { NO_WORKING_DAYS: "No working days in this range" };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Counted here as on the server, so the sentence and the picture follow the dates at once. */
function describe(start: IsoDate, end: IsoDate, holidays: ReadonlySet<IsoDate>, halves: Halves, weekdays: string): string {
  const { days, excludedHolidays } = countWorkingDays(start, end, holidays, { ...halves, weekdays });
  const parts = [`${plural(days, "working day")} · ${formatLeave({ startDate: start, endDate: end, ...halves })}`];
  if (excludedHolidays.length > 0) parts.push(`excluding ${plural(excludedHolidays.length, "holiday")} (${excludedHolidays.map((date) => formatDay(date)).join(", ")})`);
  const [first, last] = [leaveYear(start), leaveYear(end)];
  if (first !== last) {
    const until = countWorkingDays(start, `${first}-12-31` as IsoDate, holidays, { weekdays, startsAtNoon: halves.startsAtNoon }).days;
    parts.push(last === first + 1 ? `${until} in ${first} and ${days - until} in ${last}` : `over ${last - first + 1} years`);
  }
  return parts.join(", ");
}

export type EditedRequest = { id: string; version: number; kind: LeaveKind; startDate: string; endDate: string; startsAtNoon: boolean; endsAtNoon: boolean; note: string; status: "pending" | "approved" };

export function LeaveForm({
  firstDay,
  holidays,
  weekdays,
  ownLeave,
  chooseManager,
  request,
  drawer,
}: {
  /** The first day this person can take: today, or their first day at work. */
  firstDay: string;
  /** Names by date. */
  holidays: Readonly<Record<string, string>>;
  /** The weekdays this person works. */
  weekdays: string;
  ownLeave: OwnLeave[];
  /** Where an HR admin chooses their own manager. Left out for everyone else, who has to ask HR. */
  chooseManager?: string;
  /** Present when editing: the request as it was when the form was loaded. */
  request?: EditedRequest;
  /** Present in the drawer: the fields scroll, the buttons stay, Cancel asks before losing anything, and `done` closes after an edit. */
  drawer?: { close: () => void; done: (next?: string) => void };
}) {
  const router = useRouter();
  const report = useActionResult();
  // One key per form mount: a double click or a retry cannot create a second request.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [start, setStart] = useState(request?.startDate ?? "");
  const [end, setEnd] = useState(request?.endDate ?? "");
  const [kind, setKind] = useState<LeaveKind>(request?.kind ?? "annual");
  const [chosen, setHalves] = useState<Halves>(request ? { startsAtNoon: request.startsAtNoon, endsAtNoon: request.endsAtNoon } : WHOLE_DAYS);
  const halves = fitHalves(start, end, chosen);
  const { startsAtNoon, endsAtNoon } = halves;
  const [note, setNote] = useState(request?.note ?? "");
  // What the form is compared with and saved over. Newer when someone else changed the request meanwhile.
  const [base, setBase] = useState(request);
  // The outcome belongs to the choices it was computed for; any others are still being checked.
  const [outcome, setOutcome] = useState<(Outcome & { key: string }) | null>(null);
  const key = `${kind}|${start}|${end}|${startsAtNoon}|${endsAtNoon}`;
  const ready = isIso(start) && isIso(end);
  const holidayDates = useMemo(() => Object.keys(holidays), [holidays]);
  const holidaySet = useMemo(() => new Set(holidayDates as IsoDate[]), [holidayDates]);
  const changed = !base || kind !== base.kind || startsAtNoon !== base.startsAtNoon || endsAtNoon !== base.endsAtNoon || start !== base.startDate || end !== base.endDate || note.trim() !== base.note.trim();
  const preview: Preview = !ready ? { state: "idle" } : outcome?.key === key ? outcome : { state: "loading" };
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState<{ kind: LeaveKind; startsAtNoon: boolean; endsAtNoon: boolean; startDate: string; endDate: string; note: string | null; version: number; status: string } | null>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isIso(start) || !isIso(end)) return;
    const forKey = key;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await reach(previewLeaveAction({ kind, startDate: start, endDate: end, startsAtNoon, endsAtNoon, requestId: request?.id }));
      if (cancelled) return;
      if (!result.ok) setOutcome({ key: forKey, state: "error", message: result.message });
      else if (!result.data.ok) setOutcome({ key: forKey, state: "error", code: result.data.code, message: MESSAGES[result.data.code] ?? result.data.message });
      else setOutcome({ key: forKey, state: "ok", data: result.data });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, kind, start, end, startsAtNoon, endsAtNoon, request?.id]);

  function takeNewer(newer: NonNullable<typeof stale>) {
    setBase({ ...request!, kind: newer.kind, startDate: newer.startDate, endDate: newer.endDate, startsAtNoon: newer.startsAtNoon, endsAtNoon: newer.endsAtNoon, note: newer.note ?? "", version: newer.version, status: newer.status as EditedRequest["status"] });
    setStale(null);
  }

  const canSubmit = preview.state === "ok" && changed && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFormError(null);
    const approver = preview.state === "ok" ? preview.data.approver : "your approver";
    const result = request
      ? await reach(editLeaveAction({ requestId: request.id, version: base!.version, kind, startDate: start, endDate: end, startsAtNoon, endsAtNoon, note }))
      : await reach(submitLeaveAction({ kind, startDate: start, endDate: end, startsAtNoon, endsAtNoon, note, idempotencyKey }));
    const done = report(result, {
      success: request ? "Leave updated. It is waiting for approval." : `Request sent to ${approver}`,
      onStale: () => {
        const current = !result.ok ? (result.details?.current as typeof stale) : null;
        if (current) setStale(current);
      },
      onSuccess: (data) => {
        if (drawer) drawer.done(request ? undefined : `/leave/${data.id}`);
        else router.push(`/leave/${data.id}`);
      },
    });
    if (!done) {
      if (!result.ok && result.code !== "STALE") {
        const status = result.code === "CONFLICT" ? result.details?.status : undefined;
        setFormError(status ? `This request was ${String(status)} while you were editing, so it can no longer be changed. What you typed is still here.` : (MESSAGES[result.code] ?? result.message));
      }
      submitting.current = false;
      setBusy(false);
    }
  }

  const fields = (
    <>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <KindField id="kind" value={kind} onChange={setKind} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="start-date">Start date</Label>
          <DateField
            id="start-date"
            label="Start date"
            min={firstDay}
            start={firstDay}
            holidays={holidayDates}
            value={start}
            onChange={(day) => {
              setStart(day);
              if (!isIso(end) || day > end) setEnd(day);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="end-date">End date</Label>
          <DateField id="end-date" label="End date" min={start || firstDay} start={start || firstDay} holidays={holidayDates} value={end} onChange={setEnd} />
        </div>
      </div>
      <HalfDayFields id="half" start={start} end={end} value={halves} onChange={setHalves} />
      <div role="status" aria-live="polite" className="min-h-16 shrink-0 rounded-lg border border-(--edge) px-4 py-3 text-sm">
        {!ready ? <p className="text-muted-foreground">Choose your dates to see how many working days this uses.</p> : null}
        {ready ? (
          <>
            <p className="font-medium">{describe(start as IsoDate, end as IsoDate, holidaySet, halves, weekdays)}</p>
            {preview.state === "loading" ? <p className="text-muted-foreground">Checking your balance…</p> : null}
            {preview.state === "ok" ? <p className="text-muted-foreground">{usesAllowance(kind) ? `Balance after this request: ${plural(preview.data.availableAfter, "day")}` : "Your allowance stays as it is"}</p> : null}
            {preview.state === "error" && preview.code === "NO_APPROVER" && chooseManager ? (
              <p className="font-medium text-destructive">
                Nobody can approve your leave yet.{" "}
                <Link href={chooseManager} className="underline underline-offset-4">Choose a manager for yourself</Link>
              </p>
            ) : preview.state === "error" ? (
              <p className="font-medium text-destructive">{preview.message}</p>
            ) : null}
            <div className="mt-3">
              <LeaveDays start={start} end={end} {...halves} weekdays={weekdays} holidays={holidays} others={ownLeave.filter((leave) => leave.id !== request?.id)} />
            </div>
          </>
        ) : null}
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
          title={stale.status === "approved" && base?.status !== "approved" ? "This request was approved while you were editing. Saving your dates sends it for approval again." : undefined}
          values={[
            { label: "Dates", value: formatLeave({ ...stale, startDate: stale.startDate as IsoDate, endDate: stale.endDate as IsoDate }) },
            { label: "Kind", value: KIND_LABELS[stale.kind] },
            { label: "Status", value: stale.status },
          ]}
          onReload={() => {
            setKind(stale.kind);
            setHalves({ startsAtNoon: stale.startsAtNoon, endsAtNoon: stale.endsAtNoon });
            setStart(stale.startDate);
            setEnd(stale.endDate);
            setNote(stale.note ?? "");
            takeNewer(stale);
          }}
          onKeep={() => {
            takeNewer(stale);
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
