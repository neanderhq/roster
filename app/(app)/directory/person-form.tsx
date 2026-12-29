"use client";

import type { ReactNode } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { choices, type Choice } from "@/components/app/choices";
import { SelectField } from "@/components/app/select-field";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { PendingLabel } from "@/components/house/motion";
import { staffFormSchema, type StaffFormValues } from "@/features/staff/schema";
import { DateField } from "@/components/app/date-field";
import { WeekdaysField } from "@/components/app/weekdays-field";
import { FULL_WEEK } from "@/lib/dates/working-days";
import type { FieldErrors } from "@/lib/errors";

export type Option = { id: string; name: string };

/** Said wherever someone is left without a manager. It never stops saving: the top of the chart has none. */
export const NO_MANAGER = "Without a manager, HR approves their leave";

export function NoManager({ id }: { id?: string }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-sm text-status-pending-fg">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 flex-none" />
      {NO_MANAGER}
    </p>
  );
}

export const ROLE_OPTIONS = [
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
  workingWeekdays: FULL_WEEK,
  startDate: "",
};

/** One editor for inviting and editing. `onSubmit` returns field errors to show next to the inputs. */
export function StaffForm({
  defaults,
  departments,
  managers,
  submitLabel,
  pendingLabel,
  changesOnly = false,
  notice,
  onSubmit,
}: {
  defaults: StaffFormValues;
  departments: Option[];
  managers: Option[];
  submitLabel: string;
  pendingLabel: string;
  /** Editing: nothing to save until something differs. */
  changesOnly?: boolean;
  /** Above the fields. */
  notice?: ReactNode;
  onSubmit: (values: StaffFormValues) => Promise<FieldErrors | void>;
}) {
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<StaffFormValues>({ resolver: zodResolver(staffFormSchema), defaultValues: defaults });

  const noManager = !useWatch({ control, name: "managerId" });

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

  const list = (field: "role" | "departmentId" | "managerId", options: readonly Choice[]) => (
    <Controller
      control={control}
      name={field}
      render={({ field: { value, onChange } }) => <SelectField id={field} options={options} value={value ?? ""} onChange={onChange} invalid={!!errors[field]} describedBy={errors[field] ? `${field}-error` : field === "managerId" && noManager ? "no-manager" : undefined} />}
    />
  );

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
        {list("role", ROLE_OPTIONS)}
        {error("role")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="departmentId">Department</Label>
        {list("departmentId", choices("None", departments))}
        {error("departmentId")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="managerId">Manager</Label>
        {list("managerId", choices("None", managers))}
        {error("managerId") ?? (noManager ? <NoManager id="no-manager" /> : null)}
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="startDate">Start date (optional)</Label>
        <Controller control={control} name="startDate" render={({ field: { value, onChange } }) => <DateField id="startDate" label="Start date" clearable value={value} onChange={onChange} invalid={!!errors.startDate} />} />
        {error("startDate")}
        <p className="text-xs text-muted-foreground">Their first day at work. In that year they get a part of the allowance: from July on, half.</p>
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <span className="text-sm leading-none font-medium">Working days</span>
        <Controller
          control={control}
          name="workingWeekdays"
          render={({ field: { value, onChange } }) => <WeekdaysField label="Working days" value={value} onChange={onChange} invalid={!!errors.workingWeekdays} describedBy={errors.workingWeekdays ? "workingWeekdays-error" : "working-days-help"} />}
        />
        {error("workingWeekdays")}
        <p id="working-days-help" className="text-xs text-muted-foreground">
          Leave is counted on these days only.{changesOnly ? " A change recounts requests that are waiting and leave that has not started." : ""}
        </p>
      </div>
    </div>
  );
  // In a drawer the fields scroll and the button stays at the bottom.
  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <SheetBody>
        {notice}
        {fields}
      </SheetBody>
      <SheetFooter>
        <Button type="submit" disabled={isSubmitting || (changesOnly && !isDirty)}>
          <PendingLabel busy={isSubmitting} label={submitLabel} pending={pendingLabel} />
        </Button>
      </SheetFooter>
    </form>
  );
}
