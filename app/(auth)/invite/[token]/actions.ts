"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { acceptInvitation } from "@/features/staff/service";
import { getAuth } from "@/lib/auth/server";
import { clientIp } from "@/lib/client-ip";

export type AcceptState = { error: string | null };

export async function acceptInviteAction(token: string, _previous: AcceptState, formData: FormData): Promise<AcceptState> {
  const requestHeaders = await headers();
  const password = String(formData.get("password") ?? "");
  const outcome = await acceptInvitation({
    token,
    password,
    confirmation: String(formData.get("confirmation") ?? ""),
    ip: clientIp(requestHeaders),
  });
  if (!outcome.ok) return { error: outcome.message };
  // Signed in through Better Auth so nextCookies sets the session cookie on this response.
  await getAuth().api.signInEmail({ body: { email: outcome.email, password }, headers: requestHeaders });
  redirect("/");
}
