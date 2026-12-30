"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useView } from "@/components/app/view";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * Puts the keyboard back on the link of a request. The page behind may have been replaced by its loading
 * shape for a moment, which drops the focus, so this waits until the link shows again.
 */
function returnTo(id: string) {
  const until = performance.now() + 3000;
  const look = () => {
    // Someone who has moved on already keeps their place.
    if (document.activeElement && document.activeElement !== document.body) return;
    const link = [...document.querySelectorAll<HTMLElement>(`main a[href*="request=${CSS.escape(id)}"]`)].find((one) => one.checkVisibility());
    if (link) link.focus({ preventScroll: true });
    if (performance.now() < until) setTimeout(look, link ? 250 : 50);
  };
  setTimeout(look);
}

/** One request over the page it was opened from. It has an address, so Back closes it and a link opens it. `closed` is the page without it. */
export function RequestDrawer({ id, closed, buttons, title, description, children }: { id: string; closed: string; buttons: ReactNode; title: string; description: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  // Someone's profile opened from here takes its place, and Back brings the request back.
  const { covered } = useView();
  useEffect(() => () => returnTo(id), [id]);
  return (
    <Sheet open={open && !covered} onOpenChange={setOpen}>
      <SheetContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!open) router.push(closed, { scroll: false });
        }}
      >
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
