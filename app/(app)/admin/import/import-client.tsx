"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { applyImportAction, cancelImportAction, uploadImportAction } from "@/features/imports/actions";
import type { ValidatedImportRow } from "@/features/imports/service";

type Counts = Record<"create" | "update" | "unchanged" | "error", number>;

const subscribe = () => () => {};

export function ImportClient() {
  // A file chosen before hydration would never reach the upload handler.
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const report = useActionResult();
  const [preview, setPreview] = useState<{ batchId: string; counts: Counts; rows: ValidatedImportRow[]; filename: string } | null>(null);
  const [outcome, setOutcome] = useState<Counts | null>(null);
  const [sendInvites, setSendInvites] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [applying, setApplying] = useState(false);

  const grouped = useMemo(() => groupRows(preview?.rows ?? []), [preview?.rows]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const result = await uploadImportAction({ filename: file.name, content: await file.text() });
      if (result.ok) {
        setPreview({ ...result.data, filename: file.name });
        setOutcome(null);
        report(result, { success: "Preview ready" });
      } else {
        report(result);
      }
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Upload a CSV</CardTitle>
          <CardDescription>
            Download the template, add people, then upload the completed file. When filled in, allowance and opening balance set each person’s balance for the current year.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="sr-only" htmlFor="import-file">
              Choose a CSV file
            </label>
            <Input
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              disabled={!ready || uploading || applying}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
              }}
            />
            <Button asChild variant="outline">
              <a href="/api/imports/template">Download template</a>
            </Button>
          </div>
          {uploading ? <p className="text-sm text-muted-foreground">Checking your file…</p> : null}
        </CardContent>
      </Card>

      {outcome ? (
        <Card>
          <CardHeader>
            <CardTitle>Import applied</CardTitle>
            <CardDescription>{Object.values(outcome).reduce((total, value) => total + value, 0)} rows processed.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 text-sm">
            {COUNT_LABELS.map((label) => (
              <span key={label} className="rounded-full border px-3 py-1">
                {outcome[label]} {label}
              </span>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle>Review {preview.filename}</CardTitle>
            <CardDescription>Check the preview before applying it.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Tabs defaultValue="create">
              <TabsList className="flex w-full flex-wrap justify-start">
                {COUNT_LABELS.map((label) => (
                  <TabsTrigger key={label} value={label}>
                    {label} ({preview.counts[label]})
                  </TabsTrigger>
                ))}
              </TabsList>
              {COUNT_LABELS.map((label) => (
                <TabsContent key={label} value={label}>
                  <RowTable rows={grouped[label]} variant={label} />
                </TabsContent>
              ))}
            </Tabs>

            {preview.counts.error > 0 ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button asChild variant="outline">
                  <a href={`/api/imports/errors?batchId=${encodeURIComponent(preview.batchId)}`}>Download errors as CSV</a>
                </Button>
                <Button disabled>Apply import</Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Checkbox checked={sendInvites} onCheckedChange={(checked) => setSendInvites(checked === true)} />
                  Send invitations to new people
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <ConfirmDialog
                    trigger={<Button variant="outline">Cancel import</Button>}
                    title="Cancel this import?"
                    description="The stored preview will be discarded."
                    confirmLabel="Cancel import"
                    onConfirm={async () => {
                      const result = await cancelImportAction({ batchId: preview.batchId });
                      if (result.ok) {
                        setPreview(null);
                        report(result, { success: "Import cancelled" });
                      } else {
                        report(result);
                      }
                    }}
                  />
                  <ConfirmDialog
                    trigger={<Button disabled={applying}>Apply import</Button>}
                    title="Apply this import?"
                    description={`${preview.counts.create} people will be added, ${preview.counts.update} will be updated and ${preview.counts.unchanged} will stay unchanged.`}
                    confirmLabel="Apply import"
                    destructive={false}
                    onConfirm={async () => {
                      setApplying(true);
                      try {
                        const result = await applyImportAction({ batchId: preview.batchId, sendInvites });
                        if (result.ok) {
                          setOutcome(result.data.counts);
                          setPreview(null);
                          report(result, { success: "Import applied" });
                        } else {
                          report(result);
                        }
                      } finally {
                        setApplying(false);
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

const COUNT_LABELS = ["create", "update", "unchanged", "error"] as const;

function groupRows(rows: ValidatedImportRow[]) {
  return {
    create: rows.filter((row) => row.action === "create"),
    update: rows.filter((row) => row.action === "update"),
    unchanged: rows.filter((row) => row.action === "unchanged"),
    error: rows.filter((row) => row.action === "error"),
  };
}

function RowTable({ rows, variant }: { rows: ValidatedImportRow[]; variant: (typeof COUNT_LABELS)[number] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No rows in this tab.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-160 border-collapse text-sm">
        <thead>
          <tr className="text-left">
            <th className="w-16 border-b p-2">Row</th>
            {variant === "error" ? <th className="border-b p-2">Errors</th> : <th className="border-b p-2">Person</th>}
            {variant === "update" ? <th className="border-b p-2">Changes</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rowNumber} className="align-top">
              <td className="border-b p-2">{row.rowNumber}</td>
              <td className="border-b p-2">
                {variant === "error"
                  ? (row.action === "error" ? row.errors : []).map((error) => (
                      <p key={`${row.rowNumber}-${error.field}-${error.message}`}>
                        {error.field}: {error.message}
                      </p>
                    ))
                  : `${row.row?.email ?? "Unknown email"} — ${row.row?.full_name ?? "Unknown name"}`}
              </td>
              {variant === "update" ? (
                <td className="border-b p-2">
                  {row.action === "update"
                    ? Object.entries(row.diff ?? {}).map(([field, change]) => (
                        <p key={field}>
                          {field}: {formatValue(change.from)} → {formatValue(change.to)}
                        </p>
                      ))
                    : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatValue(value: unknown): string {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}
