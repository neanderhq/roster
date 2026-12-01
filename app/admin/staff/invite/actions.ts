"use server";

import { inviteStaff } from "@/features/staff/service";
import { requireRole } from "@/lib/authz/viewer";
import { toFailure, DomainError } from "@/lib/errors";

export type InviteState = { error: string | null; fieldErrors?: Record<string, string[]>; invited?: string };

export async function inviteAction(_previous: InviteState, formData: FormData): Promise<InviteState> {
  const actor = await requireRole("hr_admin");
  const text = (name: string) => {
    const value = String(formData.get(name) ?? "").trim();
    return value === "" ? undefined : value;
  };
  try {
    await inviteStaff(actor, {
      name: text("name") ?? "",
      email: text("email") ?? "",
      role: (text("role") ?? "employee") as "employee",
      departmentId: text("departmentId"),
      managerId: text("managerId"),
    });
    return { error: null, invited: text("email") };
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message, fieldErrors: error.fieldErrors };
    return { error: toFailure(error).message };
  }
}
