"use client";

import { useState } from "react";
import { reach } from "@/lib/reach";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useEmailOff } from "@/components/app/email-state";
import { InvitationNotSent } from "@/components/app/invitation-link";
import { FormSheet, useAddressedDrawer } from "@/components/app/form-sheet";
import { useActionResult } from "@/components/app/use-action-result";
import { inviteStaffAction } from "@/features/staff/actions";
import type { InvitationResult } from "@/features/staff/service";
import { EMPTY_STAFF_FORM, StaffForm, type Option } from "./person-form";

export function InviteSheet({ departments, managers }: { departments: Option[]; managers: Option[] }) {
  const [open, setOpen] = useAddressedDrawer("invite");
  const router = useRouter();
  const report = useActionResult();
  const off = useEmailOff();
  const [unsent, setUnsent] = useState<InvitationResult | null>(null);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Invite person</Button>
      <FormSheet open={open} onClose={() => setOpen(false)} title="Invite person" description={off ? "Email is not set up. You get a link to send them yourself." : "They get an email with a link to set a password."}>
        <StaffForm
          defaults={EMPTY_STAFF_FORM}
          departments={departments}
          managers={managers}
          submitLabel={off ? "Create invitation" : "Send invitation"}
          pendingLabel={off ? "Creating…" : "Sending…"}
          onSubmit={async (values) => {
            const result = await reach(inviteStaffAction({
              name: values.name,
              email: values.email,
              jobTitle: values.jobTitle || null,
              role: values.role,
              workingWeekdays: values.workingWeekdays,
              startDate: values.startDate || null,
              departmentId: values.departmentId || undefined,
              managerId: values.managerId || undefined,
            }));
            let fieldErrors: Record<string, string[]> | undefined;
            report(result, {
              success: (invited) => (invited.delivery === "sent" ? `Invitation sent to ${values.email}` : ""),
              onFieldErrors: (errors) => (fieldErrors = errors),
              onSuccess: (invited) => {
                setOpen(false);
                if (invited.delivery !== "sent") setUnsent(invited);
                router.refresh();
              },
            });
            return fieldErrors;
          }}
        />
      </FormSheet>
      <InvitationNotSent invited={unsent} onClose={() => setUnsent(null)} />
    </>
  );
}
