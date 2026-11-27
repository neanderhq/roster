"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useActionResult } from "@/components/app/use-action-result";
import { recordLeaveAction } from "@/features/leave/actions";

const select = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** HR enters leave for someone, including dates in the past. It is approved at once. */
export function RecordLeave({ people }: { people: Array<{ id: string; name: string }> }) {
  const [open, setOpen] = useState(false);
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
    const result = await recordLeaveAction({ employeeId, startDate, endDate: endDate || startDate, note });
    report(result, {
      success: `Recorded leave for ${person}`,
      onFieldErrors: setErrors,
      onSuccess: () => {
        setOpen(false);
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
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button>Record leave</Button>
      </SheetTrigger>
      <SheetContent className="overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Record leave</SheetTitle>
          <SheetDescription>Approved immediately and shown as recorded by you. The person is told by email.</SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 px-4 pb-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="record-person">Person</Label>
            <select id="record-person" className={select} value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} aria-invalid={error("employeeId") ? true : undefined}>
              <option value="">Choose a person</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
            {error("employeeId") ? <p role="alert" className="text-sm text-destructive">{error("employeeId")}</p> : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="record-start">Start date</Label>
              <Input
                id="record-start"
                type="date"
                value={startDate}
                onChange={(event) => {
                  setStart(event.target.value);
                  if (!endDate || event.target.value > endDate) setEnd(event.target.value);
                }}
              />
              {error("startDate") ? <p role="alert" className="text-sm text-destructive">{error("startDate")}</p> : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="record-end">End date</Label>
              <Input id="record-end" type="date" value={endDate} min={startDate} onChange={(event) => setEnd(event.target.value)} />
              {error("endDate") ? <p role="alert" className="text-sm text-destructive">{error("endDate")}</p> : null}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="record-note">Note (optional)</Label>
            <Textarea id="record-note" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <Button type="submit" disabled={busy || !employeeId || !startDate}>
            Record leave
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
