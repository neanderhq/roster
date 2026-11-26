"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { staffFormSchema, type StaffFormValues } from "@/features/staff/schema";
import type { FieldErrors } from "@/lib/errors";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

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
  onSubmit,
}: {
  defaults: StaffFormValues;
  departments: Option[];
  managers: Option[];
  submitLabel: string;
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

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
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
        <select id="role" className={selectClass} {...register("role")}>
          {ROLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {error("role")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="departmentId">Department</Label>
        <select id="departmentId" className={selectClass} {...register("departmentId")}>
          <option value="">None</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
        {error("departmentId")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="managerId">Manager</Label>
        <select id="managerId" className={selectClass} {...invalid("managerId")} {...register("managerId")}>
          <option value="">None</option>
          {managers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.name}
            </option>
          ))}
        </select>
        {error("managerId")}
      </div>
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
