import { loadInviteOptions } from "@/features/staff/queries";
import { requireRole } from "@/lib/authz/viewer";
import { InviteForm } from "./invite-form";

export const metadata = { title: "Invite someone" };

// Phase 4 adds the full staff editor; this is the minimum HR needs to onboard people.
export default async function InvitePage() {
  await requireRole("hr_admin");
  const options = await loadInviteOptions();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Invite someone</h1>
      <InviteForm departments={options.departments} managers={options.managers} />
    </main>
  );
}
