"use client";

import { useState, type ComponentProps } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FormSheet } from "@/components/app/form-sheet";
import { Button } from "@/components/ui/button";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { LeaveForm } from "./leave-form";

type Props = Omit<ComponentProps<typeof LeaveForm>, "drawer"> & { path: string; title: string; description: string };

/** The leave form over the page it was opened from. `closed` says why there is nothing to edit any more. */
export function LeaveDrawer(props: Props | { path: string; title: string; closed: string }) {
  // The router keeps this slot after moving on, so the address decides whether it shows.
  return usePathname() === props.path ? <Drawer key={props.path} {...props} /> : null;
}

function Drawer(props: Props | { path: string; title: string; closed: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const back = () => {
    // The page behind was kept in memory: show it with what was just saved.
    window.addEventListener("popstate", () => setTimeout(() => router.refresh()), { once: true });
    router.back();
  };
  if ("closed" in props) {
    return (
      <FormSheet small open={open} onClose={() => setOpen(false)} onClosed={back} title={props.title}>
        {(close) => (
          <>
            <SheetBody><p className="text-sm">{props.closed}</p></SheetBody>
            <SheetFooter><Button type="button" variant="outline" onClick={close}>Close</Button></SheetFooter>
          </>
        )}
      </FormSheet>
    );
  }
  const { title, description, today, holidays, ownLeave, request } = props;
  return (
    <FormSheet small open={open} onClose={() => setOpen(false)} onClosed={request ? back : () => router.back()} title={title} description={description}>
      {(close, done) => <LeaveForm today={today} holidays={holidays} ownLeave={ownLeave} request={request} drawer={{ close, done }} />}
    </FormSheet>
  );
}
