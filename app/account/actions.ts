"use server";

import { requireUser } from "@/lib/authz/viewer";
import { sendPasswordChangedEmail } from "@/lib/auth/recovery";

/** Called by the account page after `authClient.changePassword` succeeded. */
export async function passwordChangedAction(): Promise<void> {
  const viewer = await requireUser();
  await sendPasswordChangedEmail({ id: viewer.userId, email: viewer.email });
}
