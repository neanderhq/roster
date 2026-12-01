"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inviteAction, type InviteState } from "./actions";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

type Option = { id: string; name: string };

export function InviteForm({ departments, managers }: { departments: Option[]; managers: Option[] }) {
  const [state, action, pending] = useActionState(inviteAction, { error: null } as InviteState);
  const fieldError = (name: string) => state.fieldErrors?.[name]?.[0];
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" required maxLength={120} aria-invalid={!!fieldError("name")} />
        {fieldError("name") ? <p className="text-sm text-destructive">{fieldError("name")}</p> : null}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required aria-invalid={!!fieldError("email")} />
        {fieldError("email") ? <p className="text-sm text-destructive">{fieldError("email")}</p> : null}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="role">Role</Label>
        <select id="role" name="role" defaultValue="employee" className={selectClass}>
          <option value="employee">Employee</option>
          <option value="manager">Manager</option>
          <option value="hr_admin">HR admin</option>
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="departmentId">Department</Label>
        <select id="departmentId" name="departmentId" defaultValue="" className={selectClass}>
          <option value="">None</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="managerId">Manager</Label>
        <select id="managerId" name="managerId" defaultValue="" className={selectClass}>
          <option value="">None</option>
          {managers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.name}
            </option>
          ))}
        </select>
        {fieldError("managerId") ? <p className="text-sm text-destructive">{fieldError("managerId")}</p> : null}
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      {state.invited ? <p role="status">Invitation sent to {state.invited}.</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send invitation"}
      </Button>
    </form>
  );
}
