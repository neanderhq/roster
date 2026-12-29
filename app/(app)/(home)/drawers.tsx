"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** The number of days left. Pressing it shows how it is worked out. */
export function DaysLeft({ year, available, children }: { year: number; available: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="-mx-2 -my-1 cursor-pointer rounded-lg px-2 py-1 text-left transition-colors hover:bg-accent/60">
        <span className="text-4xl leading-11 font-semibold tracking-tight tabular-nums">{Math.abs(available)}</span>{" "}
        <span className="text-base font-medium">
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

/** One request over the dashboard. Its address is `/?request=…`, so Back closes it and a link opens it. */
export function RequestDrawer({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent onCloseAutoFocus={() => router.push("/", { scroll: false })}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-6">{children}</SheetBody>
      </SheetContent>
    </Sheet>
  );
}
