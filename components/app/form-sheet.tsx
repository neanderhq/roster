"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** A drawer with its own address: `?open=name`. Opening it asks the server for nothing. */
export function useAddressedDrawer(name: string): [boolean, (open: boolean) => void] {
  const params = useSearchParams();
  const open = params.get("open") === name;
  const set = (next: boolean) => {
    const url = new URL(location.href);
    if (next) url.searchParams.set("open", name);
    else url.searchParams.delete("open");
    window.history[next ? "pushState" : "replaceState"](null, "", url);
  };
  return [open, set];
}

/** A form in the drawer. Closing it asks first when something was typed or picked since `saved` last changed. */
export function FormSheet({
  open,
  onClose,
  onClosed,
  title,
  description,
  saved,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** After the drawer has left the screen. */
  onClosed?: () => void;
  title: string;
  description?: ReactNode;
  saved?: string | number;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState({ open, saved, dirty: false });
  // A new opening, or a save, starts clean.
  if (state.open !== open || state.saved !== saved) setState({ open, saved, dirty: false });
  const [leaving, setLeaving] = useState(false);

  function leave() {
    setLeaving(true);
    onClose();
  }
  function close() {
    if (state.dirty) setAsking(true);
    else leave();
  }

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
        <SheetContent
          onInput={() => setState((current) => ({ ...current, dirty: true }))}
          onCloseAutoFocus={() => {
            // Not when the page moved on by itself, as after sending the form.
            if (!leaving) return;
            setLeaving(false);
            onClosed?.();
          }}
        >
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            {description ? <SheetDescription>{description}</SheetDescription> : null}
          </SheetHeader>
          {typeof children === "function" ? children(close) : children}
        </SheetContent>
      </Sheet>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard what you entered?</AlertDialogTitle>
            <AlertDialogDescription>It has not been saved.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setAsking(false);
                leave();
              }}
            >
              Discard
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
