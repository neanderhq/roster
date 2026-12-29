"use client";

import { reach } from "@/lib/reach";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { StaleSaveNotice } from "@/components/app/stale-save-notice";
import { useActionResult } from "@/components/app/use-action-result";
import { updateStaffAction } from "@/features/staff/actions";
import type { StaffFormValues } from "@/features/staff/schema";
import { StaffForm, type Option } from "../staff-form";

type Current = StaffFormValues & { version: number };

export function StaffEditor({
  userId,
  version,
  defaults,
  departments,
  managers,
}: {
  userId: string;
  version: number;
  defaults: StaffFormValues;
  departments: Option[];
  managers: Option[];
}) {
  const router = useRouter();
  const report = useActionResult();
  const [stale, setStale] = useState<Current | null>(null);
  const [formKey, setFormKey] = useState(0);

  const name = (list: Option[], id: string | null | undefined) => list.find((item) => item.id === id)?.name ?? "";

  return (
    <div className="flex flex-col gap-4">
      {stale ? (
        <StaleSaveNotice
          values={[
            { label: "Name", value: stale.name },
            { label: "Email", value: stale.email },
            { label: "Job title", value: stale.jobTitle },
            { label: "Role", value: stale.role },
            { label: "Department", value: name(departments, stale.departmentId) },
            { label: "Manager", value: name(managers, stale.managerId) },
          ]}
          onReload={() => {
            setStale(null);
            setFormKey((key) => key + 1);
            router.refresh();
          }}
        />
      ) : null}
      <StaffForm
        key={`${version}-${formKey}`}
        defaults={defaults}
        departments={departments}
        managers={managers}
        submitLabel="Save changes"
        onSubmit={async (values) => {
          const result = await reach(updateStaffAction({
            userId,
            version,
            name: values.name,
            email: values.email,
            jobTitle: values.jobTitle || null,
            departmentId: values.departmentId || null,
            managerId: values.managerId || null,
            role: values.role,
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
                  role: (current.role ?? "employee") as StaffFormValues["role"],
                  version: Number(current.version),
                });
              }
            },
            onSuccess: () => router.refresh(),
          });
          // Business-rule failures (loop, role, last admin) belong next to the manager or role field.
          if (!result.ok && !fieldErrors) {
            if (result.code === "MANAGER_LOOP" || result.code === "MANAGER_ROLE") fieldErrors = { managerId: [result.message] };
            if (result.code === "LAST_HR_ADMIN" || result.code === "HAS_REPORTS") fieldErrors = { role: [result.message] };
          }
          return fieldErrors;
        }}
      />
    </div>
  );
}
