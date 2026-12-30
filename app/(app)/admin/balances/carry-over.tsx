"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FormSheet, useAddressedDrawer } from "@/components/app/form-sheet";
import { SelectField } from "@/components/app/select-field";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { applyCarryOverAction, previewCarryOverAction } from "@/features/balances/actions";
import type { CarryOverPlan } from "@/features/balances/carry-over";
import { reach } from "@/lib/reach";

const people = (count: number) => (count === 1 ? "1 person" : `${count} people`);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Moves unused days into the next leave year for everyone at once, after showing what happens to whom. */
export function CarryOver({ years, initial }: { years: number[]; initial: number }) {
  const [open, setOpen] = useAddressedDrawer("carry-over");
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Carry over days
      </Button>
      <FormSheet open={open} onClose={() => setOpen(false)} title="Carry over days" description="Moves unused days into the next year. Nothing changes until you confirm.">
        {(_, done) => <Preview years={years} initial={initial} done={done} />}
      </FormSheet>
    </>
  );
}

function Preview({ years, initial, done }: { years: number[]; initial: number; done: () => void }) {
  const router = useRouter();
  const report = useActionResult();
  const [from, setFrom] = useState(initial);
  const [round, setRound] = useState(0);
  const [plan, setPlan] = useState<CarryOverPlan | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void reach(previewCarryOverAction({ from })).then((result) => {
      if (!current) return;
      setPlan(result.ok ? result.data : null);
      setProblem(result.ok ? "" : result.message);
    });
    return () => {
      current = false;
    };
  }, [from, round]);

  const shown = plan?.from === from ? plan : null;
  const of = (outcome: string) => shown?.rows.filter((row) => row.outcome === outcome) ?? [];
  const changes = of("change");
  const losing = shown?.rows.filter((row) => row.lost > 0 && row.outcome !== "hand") ?? [];
  const listed = shown?.rows.filter((row) => row.outcome === "change" || (row.lost > 0 && row.outcome !== "hand")) ?? [];

  async function apply() {
    if (!shown || busy) return;
    setBusy(true);
    const result = await reach(applyCarryOverAction({ from, stamp: shown.stamp }));
    setBusy(false);
    report(result, {
      success: (saved) => `Days carried over for ${people(saved.people)}`,
      onStale: () => {
        setProblem(result.ok ? "" : result.message);
        setRound((value) => value + 1);
      },
      onSuccess: () => {
        done();
        router.refresh();
      },
    });
  }

  return (
    <>
      <SheetBody className="flex flex-col gap-5">
        {years.length > 1 ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="carry-from">Years</Label>
            <SelectField id="carry-from" options={years.map((year) => ({ value: String(year), label: `From ${year} to ${year + 1}` }))} value={String(from)} onChange={(value) => setFrom(Number(value))} />
          </div>
        ) : (
          <p className="text-sm font-medium">
            From {from} to {from + 1}
          </p>
        )}
        {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
        {!shown && !problem ? <p role="status" className="text-sm text-muted-foreground">Counting what is left…</p> : null}
        {shown ? (
          <>
            <div role="status" className="flex flex-col gap-1.5 text-sm">
              <p className="font-medium">
                {changes.length === 0 ? "Nothing to change. Everyone has the right number already." : `${people(changes.length)} ${changes.length === 1 ? "gets" : "get"} a new number: ${plural(sum(changes.map((row) => row.days)), "day")} carried over`}
              </p>
              <p className="text-muted-foreground">
                At most {plural(shown.limit, "day")} each. <Link href="/admin/settings" className="font-medium text-foreground underline underline-offset-4">Change the limit</Link>
              </p>
              {losing.length > 0 ? <p className="text-muted-foreground">{people(losing.length)} {losing.length === 1 ? "loses" : "lose"} days above the limit, {plural(sum(losing.map((row) => row.lost)), "day")} in all.</p> : null}
              {of("hand").length > 0 ? <p className="text-muted-foreground">{people(of("hand").length)} {of("hand").length === 1 ? "keeps" : "keep"} the opening balance that HR entered by hand.</p> : null}
              {of("spent").map((row) => <p key={row.staffId} className="text-muted-foreground">{row.name} keeps {plural(row.before, "day")}, because they are already planned in {shown.to}.</p>)}
              {shown.running ? <p className="text-muted-foreground">{from} is not over yet. If leave changes until then, open this again: only the difference is corrected.</p> : null}
              {changes.length > 0 ? <p className="text-muted-foreground">These people also keep today&apos;s allowance for {shown.to}, usually {plural(shown.allowance, "day")}. Change the default before you carry over.</p> : null}
            </div>
            {listed.length > 0 ? (
              <table className="w-full text-sm">
                <caption className="sr-only">Days carried from {from} to {shown.to}</caption>
                <thead>
                  <tr className="border-b border-(--edge) text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 text-left font-medium">Person</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Left</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Carried over</th>
                    <th scope="col" className="py-2 pl-3 text-right font-medium">Not kept</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {listed.map((row) => (
                    <tr key={row.staffId} className="border-b border-(--edge) last:border-b-0">
                      <th scope="row" className="py-2.5 pr-3 text-left font-medium">{row.name}</th>
                      <td className="px-3 py-2.5 text-right">{row.left}</td>
                      <td className="px-3 py-2.5 text-right">
                        {row.outcome === "spent" ? row.before : row.days}
                        {row.outcome === "change" && row.before > 0 ? <span className="text-muted-foreground"> (was {row.before})</span> : null}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-muted-foreground">{row.lost || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </>
        ) : null}
      </SheetBody>
      <SheetFooter>
        <Button variant="outline" onClick={done}>Cancel</Button>
        <Button onClick={apply} disabled={busy || changes.length === 0}>
          <PendingLabel busy={busy} label={changes.length > 0 ? `Carry over for ${people(changes.length)}` : "Carry over"} pending="Carrying over…" />
        </Button>
      </SheetFooter>
    </>
  );
}
