"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** One request over the page it was opened from. It has an address, so Back closes it and a link opens it. `closed` is the page without it. */
export function RequestDrawer({ closed, title, description, children }: { closed: string; title: string; description: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent onCloseAutoFocus={() => router.push(closed, { scroll: false })}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-6">{children}</SheetBody>
      </SheetContent>
    </Sheet>
  );
}
