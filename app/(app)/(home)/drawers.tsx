"use client";

import { useState, type ReactNode } from "react";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** The number of days left. Pressing it shows how it is worked out. */
export function DaysLeft({ year, available, small, children }: { year: number; available: number; /** The year beside the main one. */ small?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="-mx-2 -my-1 cursor-pointer rounded-lg px-2 py-1 text-left transition-colors hover:bg-accent/60">
        <span className={small ? "font-semibold tabular-nums" : "text-4xl leading-11 font-semibold tracking-tight tabular-nums"}>{Math.abs(available)}</span>{" "}
        <span className={small ? "" : "text-base font-medium"}>
          {Math.abs(available) === 1 ? "day" : "days"} {available < 0 ? "over your allowance" : "left"} in {year}
        </span>
        <span className="sr-only">. Show how this is worked out</span>
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Your balance for {year}</SheetTitle>
            <SheetDescription>Every number comes from the rows listed under it.</SheetDescription>
          </SheetHeader>
          <SheetBody>{children}</SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
