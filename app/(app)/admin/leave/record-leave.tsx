"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DateField } from "@/components/app/date-field";
import { FormSheet, useAddressedDrawer } from "@/components/app/form-sheet";
import { choices } from "@/components/app/choices";
import { SelectField } from "@/components/app/select-field";
import { PendingLabel } from "@/components/house/motion";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useActionResult } from "@/components/app/use-action-result";
import { recordLeaveAction } from "@/features/leave/actions";

/** HR enters leave for someone, including dates in the past. It is approved at once. */
export function RecordLeave({ people }: { people: Array<{ id: string; name: string }> }) {
  const [open, setOpen] = useAddressedDrawer("record");
  const [employeeId, setEmployeeId] = useState("");
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const report = useActionResult();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    const person = people.find((candidate) => candidate.id === employeeId)?.name ?? "them";
    const result = await reach(recordLeaveAction({ employeeId, startDate, endDate: endDate || startDate, note }));
    report(result, {
      success: `Recorded leave for ${person}`,
      onFieldErrors: setErrors,
      onSuccess: () => {
        setOpen(false);
        setEmployeeId("");
        setStart("");
        setEnd("");
        setNote("");
        router.refresh();
      },
    });
    setBusy(false);
  }

  const error = (key: string) => errors[key]?.[0];
  return (
    <>
      <Button onClick={() => setOpen(true)}>Record leave</Button>
      <FormSheet small open={open} onClose={() => setOpen(false)} title="Record leave" description="Approved immediately and shown as recorded by you. The person is told by email.">
        {(close) => (
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <SheetBody className="flex flex-col gap-5">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="record-person">Person</Label>
                <SelectField id="record-person" options={choices("Choose a person", people)} value={employeeId} onChange={setEmployeeId} invalid={!!error("employeeId")} />
                {error("employeeId") ? <p role="alert" className="text-sm text-destructive">{error("employeeId")}</p> : null}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="record-start">Start date</Label>
                  <DateField
                    id="record-start"
                    label="Start date"
                    value={startDate}
                    onChange={(day) => {
                      setStart(day);
                      if (!endDate || day > endDate) setEnd(day);
                    }}
                  />
                  {error("startDate") ? <p role="alert" className="text-sm text-destructive">{error("startDate")}</p> : null}
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="record-end">End date</Label>
                  <DateField id="record-end" label="End date" value={endDate} min={startDate} start={startDate} onChange={setEnd} />
                  {error("endDate") ? <p role="alert" className="text-sm text-destructive">{error("endDate")}</p> : null}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="record-note">Note (optional)</Label>
                <Textarea id="record-note" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
              </div>
            </SheetBody>
            <SheetFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !employeeId || !startDate}>
                <PendingLabel busy={busy} label="Record leave" pending="Saving…" />
              </Button>
            </SheetFooter>
          </form>
        )}
      </FormSheet>
    </>
  );
}
