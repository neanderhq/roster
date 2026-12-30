"use server";

import { requireUser } from "@/lib/authz/viewer";
import { afterPasswordChange } from "@/lib/auth/recovery";

/** Called by the account page after `authClient.changePassword` succeeded. */
export async function passwordChangedAction(): Promise<void> {
  const viewer = await requireUser();
  await afterPasswordChange({ id: viewer.userId, email: viewer.email });
}
