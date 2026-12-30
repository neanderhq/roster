"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useView } from "@/components/app/view";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** A drawer with its own address: `?open=name`. Opening it asks the server for nothing. */
export function useAddressedDrawer(name: string): [boolean, (open: boolean) => void] {
  const params = useSearchParams();
  const { covered } = useView();
  const open = params.get("open") === name && !covered;
  const set = (next: boolean) => {
    const url = new URL(location.href);
    if (next) url.searchParams.set("open", name);
    else url.searchParams.delete("open");
    window.history[next ? "pushState" : "replaceState"](null, "", url);
  };
  return [open, set];
}

/** A form in the drawer, or with `small` in a centred window as high as its content. Closing it asks first when something was typed or picked since `saved` last changed. */
export function FormSheet({
  open,
  onClose,
  onClosed,
  title,
  description,
  saved,
  small = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** After the drawer has left the screen. */
  onClosed?: () => void;
  title: string;
  description?: ReactNode;
  saved?: string | number;
  /** For a handful of simple fields, which would leave a drawer mostly empty. */
  small?: boolean;
  children: ReactNode | ((close: () => void, done: () => void) => ReactNode);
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

  const Content = small ? DialogContent : SheetContent;

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
        <Content
          className={small ? "flex flex-col gap-0 overflow-hidden p-0" : undefined}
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
          {typeof children === "function" ? children(close, leave) : children}
        </Content>
      </Sheet>
      <DiscardQuestion
        open={asking}
        onOpenChange={setAsking}
        onDiscard={() => {
          setAsking(false);
          leave();
        }}
      />
    </>
  );
}

/** A small window with its own form. Closing it from outside asks first when something was typed. */
export function FormDialog({ open, onClose, children, ...content }: { open: boolean; onClose: () => void } & ComponentProps<typeof DialogContent>) {
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState({ open, dirty: false });
  if (state.open !== open) setState({ open, dirty: false });
  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? undefined : state.dirty ? setAsking(true) : onClose())}>
        <DialogContent {...content} onInput={() => setState({ open, dirty: true })}>{children}</DialogContent>
      </Dialog>
      <DiscardQuestion
        open={asking}
        onOpenChange={setAsking}
        onDiscard={() => {
          setAsking(false);
          onClose();
        }}
      />
    </>
  );
}

/** Asked before anything typed or picked is lost. */
export function DiscardQuestion({ open, onOpenChange, onDiscard }: { open: boolean; onOpenChange: (open: boolean) => void; onDiscard: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard what you entered?</AlertDialogTitle>
          <AlertDialogDescription>It has not been saved.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <Button variant="destructive" onClick={onDiscard}>Discard</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
