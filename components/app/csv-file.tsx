"use client";

import { useRef, useState, type ReactNode } from "react";
import { FileUp } from "lucide-react";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The text of a CSV file, or why it cannot be read. */
async function readCsv(file: File, maxSize: number, tooLarge: string): Promise<{ text: string } | { error: string }> {
  if (/\.(xlsx?|numbers|ods)$/i.test(file.name)) return { error: "This is a spreadsheet file. Save it as CSV first, then choose the CSV file." };
  if (!/\.(csv|txt|tsv)$/i.test(file.name)) return { error: "Choose a CSV file." };
  if (file.size > maxSize) return { error: tooLarge };
  const bytes = await file.arrayBuffer();
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    // Older Excel versions save CSV in the Windows character set.
    return { text: new TextDecoder("windows-1252").decode(bytes) };
  }
}

/** Drop a CSV file, or choose one. The same field in every import window. */
export function CsvFile({ template, maxSize, tooLarge, disabled, checking, onText, onError }: {
  template: string; maxSize: number; tooLarge: string; disabled: boolean; checking: boolean;
  onText: (text: string, filename: string) => void; onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  async function choose(file: File | undefined) {
    if (!file || disabled) return;
    const read = await readCsv(file, maxSize, tooLarge);
    if ("error" in read) onError(read.error);
    else onText(read.text, file.name);
  }

  return (
    <div
      data-over={over || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void choose(event.dataTransfer.files[0]);
      }}
      className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-input px-4 py-7 text-center text-sm transition-colors data-over:border-foreground data-over:bg-accent"
    >
      <FileUp aria-hidden="true" className="size-5 text-muted-foreground" />
      <p className="text-muted-foreground">Drop a CSV file here</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>
          <PendingLabel busy={checking} label="Choose file" pending="Checking…" />
        </Button>
        <Button asChild variant="ghost">
          <a href={template} download>Download template</a>
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".csv,.txt,.tsv,text/csv"
        aria-label="CSV file"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}

/** One kind of row in an import preview. A long list scrolls inside its own box. */
export function ImportGroup({ title, note, critical, children }: { title: string; note?: string; critical?: boolean; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className={cn("font-medium", critical && "text-destructive")}>{title}</h3>
      {note ? <p className="text-muted-foreground">{note}</p> : null}
      <ul aria-label={title} tabIndex={0} className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg border border-(--edge) px-4 py-3">{children}</ul>
    </section>
  );
}
