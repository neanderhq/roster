"use client";

import { useRef, useState, type FormEvent, type SyntheticEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { GroupAvatar } from "@/components/house/group-avatar";
import { PendingLabel } from "@/components/house/motion";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/app/form-sheet";
import { DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { archiveDepartmentAction, createDepartmentAction, deleteDepartmentAction, renameDepartmentAction } from "@/features/staff/actions";
import { reach } from "@/lib/reach";

type Department = { id: string; name: string; version: number; archived: boolean; people: number };
const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

export function DepartmentManager({ departments }: { departments: Department[] }) {
  const router = useRouter();
  const report = useActionResult();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLElement>(null);
  const [renaming, setRenaming] = useState<{ open: boolean; department: Department | null; count: number }>({ open: false, department: null, count: 0 });
  const [deleting, setDeleting] = useState<Department | null>(null);
  // The question keeps its name while it closes.
  const [shown, setShown] = useState<Department | null>(null);
  const inUse = shown !== null && shown.people > 0;
  // A menu opened with the mouse never gives its button the focus, so note the press as well.
  const remember = (event: SyntheticEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
  };
  const giveBack = (event: Event) => {
    event.preventDefault();
    if (opener.current?.isConnected) opener.current.focus();
  };

  const current = departments.filter((department) => !department.archived);
  const archived = departments.filter((department) => department.archived);

  async function archive(department: Department, archive: boolean) {
    report(await reach(archiveDepartmentAction({ id: department.id, archived: archive })), {
      success: archive ? `${department.name} archived` : `${department.name} restored`,
      onSuccess: () => router.refresh(),
    });
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    const result = await reach(createDepartmentAction({ name }));
    setBusy(false);
    report(result, {
      success: "Department added",
      onFieldErrors: (errors) => setError(errors.name?.[0] ?? "Check the name"),
      onSuccess: () => {
        setName("");
        router.refresh();
      },
    });
    if (!result.ok && result.code === "DUPLICATE") setError(result.message);
  }

  const item = (department: Department) => (
    <li key={department.id}>
      <GroupAvatar id={department.id} name={department.name} size="small" />
      <span className="min-w-0 flex-1 font-medium break-words">{department.name}</span>
      <span className="text-sm text-muted-foreground">{people(department.people)}</span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${department.name}`} onPointerDown={remember} onFocus={remember}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setRenaming(({ count }) => ({ open: true, department, count: count + 1 }))}>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void archive(department, !department.archived)}>{department.archived ? "Restore" : "Archive"}</DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              setShown(department);
              setDeleting(department);
            }}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <div data-panel="">
        <form data-control-row="" onSubmit={add}>
          <Label htmlFor="new-department">New department</Label>
          <Input id="new-department" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} aria-invalid={!!error} aria-describedby={error ? "new-department-error" : undefined} className="w-auto min-w-40 flex-1" />
          <Button type="submit" disabled={busy || !name.trim()}>
            <PendingLabel busy={busy} label="Add department" pending="Adding…" />
          </Button>
          {error ? <p id="new-department-error" role="alert" className="basis-full text-sm text-destructive">{error}</p> : null}
        </form>
        {current.length === 0 ? (
          <p className="border-t border-(--edge) px-6 py-10 text-center text-sm text-muted-foreground">{archived.length > 0 ? "Every department is archived. Add one above or restore one below." : "No departments yet. Add the first one above."}</p>
        ) : (
          <ul data-panel-list="" aria-label="Departments">{current.map(item)}</ul>
        )}
      </div>
      {archived.length > 0 ? (
        <Panel title="Archived" description="People in them stay. Nobody new can be added until you restore one.">
          <ul data-panel-list="" aria-label="Archived departments">{archived.map(item)}</ul>
        </Panel>
      ) : null}
      {renaming.department ? (
        <RenameDialog key={renaming.count} open={renaming.open} department={renaming.department} onClose={() => setRenaming((now) => ({ ...now, open: false }))} onCloseAutoFocus={giveBack} />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? undefined : setDeleting(null))}
        onCloseAutoFocus={giveBack}
        title={inUse ? `${shown.name} cannot be deleted yet` : `Delete ${shown?.name ?? "department"}?`}
        description={inUse ? `${people(shown.people)} ${shown.people === 1 ? "is" : "are"} still in it. Move them to another department first, or archive it instead.` : `${shown?.name ?? "It"} will be removed. This cannot be undone.`}
        blocked={
          inUse ? (
            <Button asChild>
              <Link href={`/directory?dept=${shown.id}&status=all`}>Show {people(shown.people)}</Link>
            </Button>
          ) : undefined
        }
        confirmLabel="Delete department"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          if (deleting) report(await reach(deleteDepartmentAction({ id: deleting.id })), { success: "Department deleted", onSuccess: () => router.refresh() });
        }}
      />
    </div>
  );
}

function RenameDialog({ open, department, onClose, onCloseAutoFocus }: { open: boolean; department: Department; onClose: () => void; onCloseAutoFocus: (event: Event) => void }) {
  const router = useRouter();
  const report = useActionResult();
  const [base, setBase] = useState({ name: department.name, version: department.version });
  const [name, setName] = useState(department.name);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState<typeof base | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim() || name.trim() === base.name) return;
    setBusy(true);
    setError(null);
    const result = await reach(renameDepartmentAction({ id: department.id, version: base.version, name }));
    setBusy(false);
    report(result, {
      success: "Department renamed",
      onFieldErrors: (errors) => setError(errors.name?.[0] ?? "Check the name"),
      onStale: () => {
        const current = !result.ok ? (result.details?.current as typeof base | undefined) : undefined;
        if (current) setStale({ name: current.name, version: current.version });
        else setError("Someone else changed this department. Close this and try again.");
      },
      onSuccess: () => {
        onClose();
        router.refresh();
      },
    });
    if (!result.ok && result.code === "DUPLICATE") setError(result.message);
  }

  return (
    <FormDialog open={open} onClose={onClose} className="sm:max-w-md" onCloseAutoFocus={onCloseAutoFocus} aria-describedby={undefined}>
        <form onSubmit={save} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Rename department</DialogTitle>
          </DialogHeader>
          {stale ? (
            <StaleSaveNotice
              values={[{ label: "Name", value: stale.name }]}
              onReload={() => {
                setBase(stale);
                setName(stale.name);
                setStale(null);
              }}
              onKeep={() => {
                setBase(stale);
                setStale(null);
              }}
            />
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="department-name">Name</Label>
            <Input id="department-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} aria-invalid={!!error} />
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim() || name.trim() === base.name}>
              <PendingLabel busy={busy} label="Save changes" pending="Saving…" />
            </Button>
          </DialogFooter>
        </form>
    </FormDialog>
  );
}
