"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CsvFile, ImportGroup } from "@/components/app/csv-file";
import { useAddressedDrawer } from "@/components/app/form-sheet";
import { useEmailOff } from "@/components/app/email-state";
import { useActionResult } from "@/components/app/use-action-result";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { applyImportAction, cancelImportAction, uploadImportAction } from "@/features/imports/actions";
import type { ImportPreview, ValidatedImportRow } from "@/features/imports/service";
import { NO_MANAGER } from "./person-form";
import { reach } from "@/lib/reach";

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;
const FIELDS: Record<string, string> = {
  email: "Email",
  full_name: "Name",
  job_title: "Job title",
  department: "Department",
  manager_email: "Manager",
  role: "Role",
  annual_allowance: "Allowance",
  opening_balance: "Opening balance",
};
const ROLES: Record<string, string> = { employee: "Employee", manager: "Manager", hr_admin: "HR admin" };
const shown = (field: string, value: unknown) => (value === null || value === undefined || value === "" ? "none" : field === "role" ? (ROLES[String(value)] ?? String(value)) : String(value));

type Changed = Exclude<ValidatedImportRow, { action: "error" }>;

export function PeopleImport() {
  const router = useRouter();
  const report = useActionResult();
  const [open, setAddress] = useAddressedDrawer("import");
  const [preview, setPreview] = useState<(ImportPreview & { filename: string }) | null>(null);
  const [invite, setInvite] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);

  /** Drops the stored preview. Nothing has been saved, so a failure here needs no message. */
  function startOver() {
    if (preview) void reach(cancelImportAction({ batchId: preview.batchId }));
    setPreview(null);
    setError(null);
  }

  async function check(content: string, filename: string) {
    setBusy("check");
    setError(null);
    const result = await reach(uploadImportAction({ filename: filename.slice(-120), content }));
    setBusy(null);
    if (!result.ok) return setError(result.fieldErrors ? (Object.values(result.fieldErrors)[0]?.[0] ?? result.message) : result.message);
    if (result.data.rows.length === 0) return setError("There are no people in this file.");
    setPreview({ ...result.data, filename });
  }

  async function save() {
    if (!preview || busy) return;
    setBusy("save");
    setError(null);
    const { create, update } = preview.counts;
    const result = await reach(applyImportAction({ batchId: preview.batchId, sendInvites: invite }));
    setBusy(null);
    if (!result.ok) return setError(result.fieldErrors ? (Object.values(result.fieldErrors)[0]?.[0] ?? result.message) : result.message);
    report(result, { success: [create ? `${people(create)} added` : "", update ? `${update} changed` : ""].filter(Boolean).join(", ") });
    setPreview(null);
    setAddress(false);
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy === "save") return;
        if (!next) startOver();
        else setInvite(true);
        setAddress(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">Import people</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import people</DialogTitle>
          <DialogDescription>
            {preview ? preview.filename : "Add or update many people from a spreadsheet. You see what changes before anything is saved."}
          </DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
        {preview ? (
          <Preview preview={preview} invite={invite} onInvite={setInvite} busy={busy !== null} />
        ) : (
          <div className="flex min-w-0 flex-col gap-4 text-sm">
            <CsvFile
              template="/api/imports/template"
              maxSize={1024 * 1024}
              tooLarge="This file is too large. The limit is 1 MB."
              disabled={busy !== null}
              checking={busy === "check"}
              onText={(content, filename) => void check(content, filename)}
              onError={setError}
            />
            <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
              <li>People are matched by email. A column you leave out changes nothing.</li>
              <li>An empty job title, department or manager cell removes what is there now.</li>
              <li>Allowance and opening balance count for this leave year.</li>
              <li>New people can get an invitation by email. You choose before saving.</li>
            </ul>
          </div>
        )}
        {preview ? (
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy !== null} onClick={startOver}>Back</Button>
            <Button type="button" disabled={busy !== null || preview.counts.error > 0 || preview.counts.create + preview.counts.update === 0} onClick={() => void save()}>
              <PendingLabel busy={busy === "save"} label={saveLabel(preview.counts)} pending="Saving…" />
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function saveLabel({ create, update }: ImportPreview["counts"]): string {
  if (create && update) return `Add ${people(create)}, change ${update}`;
  if (create) return `Add ${people(create)}`;
  return update ? `Change ${people(update)}` : "Nothing to save";
}

function Preview({ preview, invite, onInvite, busy }: { preview: ImportPreview; invite: boolean; onInvite: (invite: boolean) => void; busy: boolean }) {
  const { counts, rows, batchId } = preview;
  const off = useEmailOff();
  const of = (action: Changed["action"]) => rows.filter((row): row is Changed => row.action === action);
  // New people without a manager, and people who lose theirs.
  const alone = rows.filter((row): row is Changed => row.action === "create" ? !row.row.manager_email : row.action === "update" && !!row.diff?.manager_email && !row.row.manager_email);
  const summary = [`${counts.create} new`, `${counts.update} changed`, `${counts.error} ${counts.error === 1 ? "problem" : "problems"}`];
  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm">
      <p role="status" className="font-medium">
        {summary.join(", ")}
        {counts.unchanged > 0 ? <span className="font-normal text-muted-foreground"> · {people(counts.unchanged)} already up to date</span> : null}
      </p>
      {counts.error > 0 ? (
        <ImportGroup title="Problems" note="Nothing is saved until every row is right. Fix the file and choose it again." critical>
          {rows.flatMap((row) =>
            row.action === "error"
              ? row.errors.map((problem) => (
                  <li key={`${row.rowNumber}-${problem.field}-${problem.message}`} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
                    <span className="text-muted-foreground">Row {row.rowNumber}</span>
                    <span className="break-words">{FIELDS[problem.field] ?? "Row"}: {problem.message}</span>
                  </li>
                ))
              : [],
          )}
        </ImportGroup>
      ) : null}
      {counts.error > 0 ? (
        <a href={`/api/imports/errors?batchId=${encodeURIComponent(batchId)}`} download className="self-start font-medium underline underline-offset-4">Download the problems as CSV</a>
      ) : null}
      {alone.length > 0 ? (
        <ImportGroup title={`${people(alone.length)} without a manager`} note={`${NO_MANAGER}. You can save, and choose a manager later.`}>
          {alone.map(({ rowNumber, row }) => (
            <li key={rowNumber} className="break-words">{row.full_name}</li>
          ))}
        </ImportGroup>
      ) : null}
      {counts.create > 0 ? (
        <ImportGroup title="New people">
          {of("create").map(({ rowNumber, row }) => (
            <li key={rowNumber} className="grid gap-x-3 sm:grid-cols-2">
              <span className="break-words">{row.full_name}</span>
              <span className="break-words text-muted-foreground">{row.email}</span>
            </li>
          ))}
        </ImportGroup>
      ) : null}
      {counts.update > 0 ? (
        <ImportGroup title="Changes">
          {of("update").map(({ rowNumber, row, diff }) => (
            <li key={rowNumber} className="grid gap-x-3 sm:grid-cols-2">
              <span className="break-words">{row.full_name}</span>
              <span className="flex flex-col break-words">
                {Object.entries(diff ?? {}).map(([field, change]) => (
                  <span key={field}><span className="text-muted-foreground">{FIELDS[field] ?? field}: {shown(field, change.from)} →</span> {shown(field, change.to)}</span>
                ))}
              </span>
            </li>
          ))}
        </ImportGroup>
      ) : null}
      {counts.error === 0 && counts.create > 0 && off ? <p className="text-muted-foreground">Email is not set up, so nobody gets an invitation by email. You can copy a link for each new person from their page.</p> : null}
      {counts.error === 0 && counts.create > 0 && !off ? (
        <label className="flex items-start gap-2.5">
          <Checkbox checked={invite} disabled={busy} onCheckedChange={(checked) => onInvite(checked === true)} aria-describedby="import-invite" className="mt-0.5" />
          <span>
            <span className="font-medium">Send invitations to new people</span>
            <span id="import-invite" className="block text-muted-foreground">
              {invite ? `${people(counts.create)} ${counts.create === 1 ? "gets" : "get"} an email with a link to set a password.` : "Nobody gets an email. You can invite them later from their page."}
            </span>
          </span>
        </label>
      ) : null}
    </div>
  );
}
