"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { PendingLabel } from "@/components/house/motion";
import { staffFormSchema, type StaffFormValues } from "@/features/staff/schema";
import type { FieldErrors } from "@/lib/errors";

export type Option = { id: string; name: string };

const ROLE_OPTIONS = [
  { value: "employee", label: "Employee" },
  { value: "manager", label: "Manager" },
  { value: "hr_admin", label: "HR admin" },
] as const;

export const EMPTY_STAFF_FORM: StaffFormValues = {
  name: "",
  email: "",
  jobTitle: "",
  departmentId: "",
  managerId: "",
  role: "employee",
};

/** One editor for inviting and editing. `onSubmit` returns field errors to show next to the inputs. */
export function StaffForm({
  defaults,
  departments,
  managers,
  submitLabel,
  drawer = false,
  onSubmit,
}: {
  defaults: StaffFormValues;
  departments: Option[];
  managers: Option[];
  submitLabel: string;
  /** In a drawer the fields scroll and the button stays at the bottom. */
  drawer?: boolean;
  onSubmit: (values: StaffFormValues) => Promise<FieldErrors | void>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<StaffFormValues>({ resolver: zodResolver(staffFormSchema), defaultValues: defaults });

  const submit = handleSubmit(async (values) => {
    const fieldErrors = await onSubmit(values);
    if (!fieldErrors) return;
    for (const [field, messages] of Object.entries(fieldErrors)) {
      setError(field as keyof StaffFormValues, { message: messages[0] });
    }
  });

  const error = (field: keyof StaffFormValues) =>
    errors[field]?.message ? (
      <p id={`${field}-error`} className="text-sm text-destructive">
        {errors[field]?.message}
      </p>
    ) : null;
  const invalid = (field: keyof StaffFormValues) => (errors[field] ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {});

  const fields = (
    <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" maxLength={120} {...invalid("name")} {...register("name")} />
        {error("name")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" {...invalid("email")} {...register("email")} />
        {error("email")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="jobTitle">Job title</Label>
        <Input id="jobTitle" maxLength={120} {...invalid("jobTitle")} {...register("jobTitle")} />
        {error("jobTitle")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="role">Role</Label>
        <NativeSelect id="role" {...register("role")}>
          {ROLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
        {error("role")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="departmentId">Department</Label>
        <NativeSelect id="departmentId" {...register("departmentId")}>
          <option value="">None</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </NativeSelect>
        {error("departmentId")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="managerId">Manager</Label>
        <NativeSelect id="managerId" {...invalid("managerId")} {...register("managerId")}>
          <option value="">None</option>
          {managers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.name}
            </option>
          ))}
        </NativeSelect>
        {error("managerId")}
      </div>
    </div>
  );
  const save = (
    <Button type="submit" disabled={isSubmitting}>
      <PendingLabel busy={isSubmitting} label={submitLabel} pending={drawer ? "Sending…" : "Saving…"} />
    </Button>
  );
  return drawer ? (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <SheetBody>{fields}</SheetBody>
      <SheetFooter>{save}</SheetFooter>
    </form>
  ) : (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {fields}
      <div className="flex justify-end">{save}</div>
    </form>
  );
}
