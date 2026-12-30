"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Result } from "@/lib/errors";
import { reach } from "@/lib/reach";

/** Asks the server for a link that belongs to one person and copies it. Where the browser does not let the page copy, the link shows in a field. */
export function CopyLink({ get, name, field, main = false, label, onCopied, onRefused }: {
  get: () => Promise<Result<{ link: string }>>;
  name: string;
  /** What the link is, for its field. */
  field: string;
  /** The one button that matters here. */
  main?: boolean;
  /** Says whose link it is when there are several in a list. */
  label?: string;
  onCopied?: () => void;
  onRefused?: () => void;
}) {
  const report = useActionResult();
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);

  async function copy() {
    setBusy(true);
    let link = "";
    const asked = reach(get()).then((result) => {
      if (report(result) && result.ok) link = result.data.link;
      else onRefused?.();
      return link;
    });
    try {
      // The browser is handed the promise: Safari only copies while the press still counts.
      const text = asked.then((value) => {
        if (!value) throw new Error("no link");
        return new Blob([value], { type: "text/plain" });
      });
      text.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      toast.success(`Link for ${name} copied`);
      onCopied?.();
    } catch {
      setShown((await asked) || null);
    }
    setBusy(false);
  }

  return (
    <>
      <Button type="button" variant={main ? "default" : "outline"} disabled={busy} aria-label={label} onClick={copy}>
        <PendingLabel busy={busy} label="Copy link" pending="Copying…" />
      </Button>
      <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link for {name}</DialogTitle>
            <DialogDescription>Your browser did not allow copying. Select the link and copy it yourself.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="copy-link">{field}</Label>
            <Input id="copy-link" readOnly value={shown ?? ""} onFocus={(event) => event.target.select()} />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
