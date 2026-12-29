"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useActionResult } from "@/components/app/use-action-result";
import { inviteStaffAction } from "@/features/staff/actions";
import { EMPTY_STAFF_FORM, StaffForm, type Option } from "./staff-form";

export function InviteSheet({ departments, managers }: { departments: Option[]; managers: Option[] }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const report = useActionResult();
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button>Invite person</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Invite person</SheetTitle>
          <SheetDescription>They get an email with a link to set a password.</SheetDescription>
        </SheetHeader>
          <StaffForm
            defaults={EMPTY_STAFF_FORM}
            departments={departments}
            managers={managers}
            submitLabel="Send invitation"
            drawer
            onSubmit={async (values) => {
              const result = await inviteStaffAction({
                name: values.name,
                email: values.email,
                role: values.role,
                departmentId: values.departmentId || undefined,
                managerId: values.managerId || undefined,
              });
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
      </SheetContent>
    </Sheet>
  );
}
