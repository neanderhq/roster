"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** One request over the page it was opened from. It has an address, so Back closes it and a link opens it. `closed` is the page without it. */
export function RequestDrawer({ closed, buttons, title, description, children }: { closed: string; buttons: ReactNode; title: string; description: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent onCloseAutoFocus={() => router.push(closed, { scroll: false })}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-6 [&_dl]:grid-cols-2">{children}</SheetBody>
        {buttons ? <SheetFooter>{buttons}</SheetFooter> : null}
      </SheetContent>
    </Sheet>
  );
}
