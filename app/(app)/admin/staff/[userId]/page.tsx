import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { loadActiveReports, loadInviteOptions, loadManagerChoices, loadOpenInvitation, loadStaffActivity, loadStaffMember } from "@/features/staff/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { AccessPanel } from "./access-panel";
import { InvitePanel } from "./invite-panel";
import { StaffEditor } from "./staff-editor";

export const metadata = { title: "Staff member" };

function describe(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  return Object.entries(value as Record<string, unknown>)
    .map(([key, v]) => `${key}: ${v === null ? "none" : String(v)}`)
    .join(", ");
}

export default async function StaffMemberPage({ params }: { params: Promise<{ userId: string }> }) {
  await authorizePage(policies.manageStaff);
  const { userId } = await params;
  const person = await loadStaffMember(userId);
  if (!person) notFound();
  const [options, managers, invitation, activity, reports] = await Promise.all([
    loadInviteOptions(),
    loadManagerChoices(userId),
    loadOpenInvitation(userId),
    loadStaffActivity(userId),
    loadActiveReports(userId),
  ]);

  return (
    <>
      <PageHeader title={person.name} description={person.email} action={<PersonStatusBadge status={person.status} />} />
      <div className="flex flex-col gap-8">
        <StaffEditor
          userId={userId}
          version={person.version}
          defaults={{
            name: person.name,
            email: person.email,
            jobTitle: person.jobTitle ?? "",
            departmentId: person.departmentId ?? "",
            managerId: person.managerId ?? "",
            role: person.role as "employee" | "manager" | "hr_admin",
          }}
          departments={options.departments}
          managers={managers}
        />
        <AccessPanel
          userId={userId}
          name={person.name}
          version={person.version}
          deactivated={person.status === "deactivated"}
          reports={reports}
          managers={managers}
          defaultManagerId={person.managerId}
        />
        {person.status === "invited" ? (
          <InvitePanel
            userId={userId}
            name={person.name}
            expires={invitation ? new Date(invitation.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium" }) : null}
          />
        ) : null}
        <section aria-labelledby="activity-heading" className="flex max-w-xl flex-col gap-3">
          <h2 id="activity-heading" className="font-semibold">
            Activity
          </h2>
          {activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">No recorded changes yet.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {activity.map((entry) => (
                <li key={entry.id} className="rounded-md border p-3 text-sm">
                  <p className="font-medium">{entry.action}</p>
                  <p className="text-muted-foreground">
                    {entry.actorName ?? "System"} · {new Date(entry.createdAt).toLocaleString("en-GB")}
                  </p>
                  {entry.after ? <p className="break-words">{describe(entry.after)}</p> : null}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
