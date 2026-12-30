"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormSheet, useAddressedDrawer } from "@/components/app/form-sheet";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { Button } from "@/components/ui/button";
import { updateStaffAction } from "@/features/staff/actions";
import type { StaffFormValues } from "@/features/staff/schema";
import { formatDate, formatWeekdays } from "@/lib/dates/format";
import { FULL_WEEK } from "@/lib/dates/working-days";
import { ROLE_OPTIONS, StaffForm, type Option } from "../person-form";

type Current = StaffFormValues & { version: number };

/** HR's Edit button on a person's page, with the same drawer as Invite person. */
export function EditPerson(props: { userId: string; version: number; defaults: StaffFormValues; departments: Option[]; managers: Option[] }) {
  const [open, setOpen] = useAddressedDrawer("edit");
  return (
    <>
      <Button onClick={() => setOpen(true)}>Edit</Button>
      <FormSheet open={open} onClose={() => setOpen(false)} title="Edit person" description={props.defaults.name}>
        <PersonEditor {...props} onSaved={() => setOpen(false)} />
      </FormSheet>
    </>
  );
}

export function PersonEditor({ userId, version, defaults, departments, managers, onSaved }: Parameters<typeof EditPerson>[0] & { onSaved: () => void }) {
  const router = useRouter();
  const report = useActionResult();
  // What the form is compared with and saved over. Newer when someone else saved this person meanwhile.
  const [base, setBase] = useState<Current>({ ...defaults, version });
  const [stale, setStale] = useState<Current | null>(null);
  const [formKey, setFormKey] = useState(0);

  const name = (list: Option[], id: string | null | undefined) => list.find((item) => item.id === id)?.name ?? "";
  const { version: saving, ...values } = base;

  return (
      <StaffForm
        key={formKey}
        defaults={values}
        departments={departments}
        managers={managers}
        submitLabel="Save changes"
        pendingLabel="Saving…"
        changesOnly
        notice={
          stale ? (
            <div className="mb-5">
              <StaleSaveNotice
                values={[
                  { label: "Name", value: stale.name },
                  { label: "Email", value: stale.email },
                  { label: "Job title", value: stale.jobTitle },
                  { label: "Role", value: ROLE_OPTIONS.find((role) => role.value === stale.role)?.label ?? stale.role },
                  { label: "Department", value: name(departments, stale.departmentId) },
                  { label: "Manager", value: name(managers, stale.managerId) },
                  { label: "Start date", value: stale.startDate ? formatDate(stale.startDate) : "" },
                  { label: "Working days", value: formatWeekdays(stale.workingWeekdays) },
                ]}
                onReload={() => {
                  setBase(stale);
                  setStale(null);
                  setFormKey((key) => key + 1);
                }}
                onKeep={() => {
                  setBase({ ...base, version: stale.version });
                  setStale(null);
                }}
              />
            </div>
          ) : null
        }
        onSubmit={async (values) => {
          const result = await reach(updateStaffAction({
            userId,
            version: saving,
            name: values.name,
            email: values.email,
            jobTitle: values.jobTitle || null,
            departmentId: values.departmentId || null,
            managerId: values.managerId || null,
            role: values.role,
            workingWeekdays: values.workingWeekdays,
            startDate: values.startDate || null,
          }));
          let fieldErrors: Record<string, string[]> | undefined;
          report(result, {
            success: "Saved",
            onFieldErrors: (errors) => (fieldErrors = errors),
            onStale: () => {
              const current = (!result.ok && (result.details?.current as Record<string, string | null> | undefined)) || null;
              if (current) {
                setStale({
                  name: current.name ?? "",
                  email: current.email ?? "",
                  jobTitle: current.jobTitle ?? "",
                  departmentId: current.departmentId ?? "",
                  managerId: current.managerId ?? "",
                  startDate: current.startDate ?? "",
                  workingWeekdays: current.workingWeekdays ?? FULL_WEEK,
                  role: (current.role ?? "employee") as StaffFormValues["role"],
                  version: Number(current.version),
                });
              }
            },
            onSuccess: () => {
              onSaved();
              router.refresh();
            },
          });
          // Business-rule failures (loop, role, last admin) belong next to the manager or role field.
          if (!result.ok && !fieldErrors) {
            if (result.code === "MANAGER_LOOP" || result.code === "MANAGER_ROLE") fieldErrors = { managerId: [result.message] };
            if (result.code === "LAST_HR_ADMIN" || result.code === "HAS_REPORTS") fieldErrors = { role: [result.message] };
          }
          return fieldErrors;
        }}
      />
  );
}
