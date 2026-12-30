"use client";

import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";

/** Destructive actions confirm here, naming the person and the consequence. */
export function ConfirmDialog({
  trigger,
  open: shown,
  onOpenChange,
  onCloseAutoFocus,
  title,
  description,
  cancelLabel = "Cancel",
  confirmLabel,
  pendingLabel,
  destructive = true,
  blocked,
  onConfirm,
}: {
  /** Left out when something else opens it, such as a menu: then `open` and `onOpenChange` are given. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  title: string;
  description: ReactNode;
  /** Say what stays when the action itself is a cancellation, so two buttons never both say "Cancel". */
  cancelLabel?: string;
  confirmLabel: string;
  /** Shown while the server works, such as "Deleting…". */
  pendingLabel: string;
  destructive?: boolean;
  /** It cannot be done yet: the way to what stands in the way, in place of the button that does it. */
  blocked?: ReactNode;
  onConfirm: () => void | Promise<void>;
}) {
  const [own, setOwn] = useState(false);
  const open = shown ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger ? <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger> : null}
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{blocked ? "Close" : cancelLabel}</AlertDialogCancel>
          {blocked ?? <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                setOpen(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            <PendingLabel busy={busy} label={confirmLabel} pending={pendingLabel} />
          </Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
