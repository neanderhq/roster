"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useActionResult } from "@/components/app/use-action-result";
import { createDepartmentAction, deleteDepartmentAction, renameDepartmentAction } from "@/features/staff/actions";

type Department = { id: string; name: string; version: number; people: number };

function Row({ department }: { department: Department }) {
  const router = useRouter();
  const report = useActionResult();
  const [name, setName] = useState(department.name);
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="flex-wrap">
      <Label htmlFor={`dept-${department.id}`} className="sr-only">
        Name of {department.name}
      </Label>
      <Input id={`dept-${department.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="min-w-40 flex-1 sm:max-w-xs" aria-invalid={!!error} />
      <span className="text-sm text-muted-foreground">{department.people} {department.people === 1 ? "person" : "people"}</span>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="ml-auto flex gap-2">
        <Button
          variant="outline"
          disabled={name.trim() === department.name}
          onClick={async () => {
            setError(null);
            const result = await reach(renameDepartmentAction({ id: department.id, version: department.version, name }));
            report(result, {
              success: "Renamed",
              onFieldErrors: (errors) => setError(errors.name?.[0] ?? "Check the name"),
              onStale: () => setError("Someone else changed this department. Reload to see the current name."),
              onSuccess: () => router.refresh(),
            });
            if (!result.ok && result.code === "DUPLICATE") setError(result.message);
          }}
        >
          Rename
        </Button>
        <ConfirmDialog
          trigger={<Button variant="outline">Delete</Button>}
          title={`Delete ${department.name}?`}
          description={
            department.people > 0
              ? `${department.name} still has ${department.people} ${department.people === 1 ? "person" : "people"}. Move them to another department first.`
              : `${department.name} will be removed. This cannot be undone.`
          }
          confirmLabel="Delete department"
              pendingLabel="Deleting…"
          onConfirm={async () => {
            report(await reach(deleteDepartmentAction({ id: department.id })), { success: "Deleted", onSuccess: () => router.refresh() });
          }}
        />
      </div>
    </li>
  );
}

export function DepartmentManager({ departments }: { departments: Department[] }) {
  const router = useRouter();
  const report = useActionResult();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div data-panel="" className="max-w-3xl">
      <form
        data-control-row=""
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          const result = await reach(createDepartmentAction({ name }));
          report(result, {
            success: "Department added",
            onFieldErrors: (errors) => setError(errors.name?.[0] ?? "Check the name"),
            onSuccess: () => {
              setName("");
              router.refresh();
            },
          });
          if (!result.ok && result.code === "DUPLICATE") setError(result.message);
        }}
      >
          <Label htmlFor="new-department">New department</Label>
          <Input id="new-department" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-invalid={!!error} className="min-w-40 flex-1 sm:max-w-72" />
        <Button type="submit">Add department</Button>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </form>
      <ul data-panel-list="" aria-label="Departments">
        {departments.map((department) => (
          <Row key={`${department.id}-${department.version}`} department={department} />
        ))}
      </ul>
    </div>
  );
}
