"use client";

import { reach } from "@/lib/reach";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormSheet, useAddressedDrawer } from "@/components/app/form-sheet";
import { useActionResult } from "@/components/app/use-action-result";
import { inviteStaffAction } from "@/features/staff/actions";
import { EMPTY_STAFF_FORM, StaffForm, type Option } from "./person-form";

export function InviteSheet({ departments, managers }: { departments: Option[]; managers: Option[] }) {
  const [open, setOpen] = useAddressedDrawer("invite");
  const router = useRouter();
  const report = useActionResult();
  return (
    <>
      <Button onClick={() => setOpen(true)}>Invite person</Button>
      <FormSheet open={open} onClose={() => setOpen(false)} title="Invite person" description="They get an email with a link to set a password.">
        <StaffForm
          defaults={EMPTY_STAFF_FORM}
          departments={departments}
          managers={managers}
          submitLabel="Send invitation"
          pendingLabel="Sending…"
          onSubmit={async (values) => {
            const result = await reach(inviteStaffAction({
              name: values.name,
              email: values.email,
              role: values.role,
              workingWeekdays: values.workingWeekdays,
              startDate: values.startDate || null,
              departmentId: values.departmentId || undefined,
              managerId: values.managerId || undefined,
            }));
            let fieldErrors: Record<string, string[]> | undefined;
            report(result, {
              success: `Invitation sent to ${values.email}`,
              onFieldErrors: (errors) => (fieldErrors = errors),
              onSuccess: () => {
                setOpen(false);
                router.refresh();
              },
            });
            return fieldErrors;
          }}
        />
      </FormSheet>
    </>
  );
}
