import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelBody } from "@/components/app/panel";
import { RecordName } from "@/components/app/record-name";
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
      <RecordName name={person.name} />
      <PageHeader title={person.name} status={<PersonStatusBadge status={person.status} />} description={person.email} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Details">
            <PanelBody>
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
            </PanelBody>
          </Panel>
          {person.status === "invited" ? (
            <InvitePanel
              userId={userId}
              name={person.name}
              expires={invitation ? new Date(invitation.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium" }) : null}
            />
          ) : null}
          <AccessPanel
            userId={userId}
            name={person.name}
            version={person.version}
            deactivated={person.status === "deactivated"}
            reports={reports}
            managers={managers}
            defaultManagerId={person.managerId}
          />
        </div>
        <Panel title="Activity">
          {activity.length === 0 ? (
            <PanelBody className="text-muted-foreground">No recorded changes yet.</PanelBody>
          ) : (
            <ol data-panel-list="">
              {activity.map((entry) => (
                <li key={entry.id}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{entry.action}</p>
                    {entry.after ? <p className="break-words">{describe(entry.after)}</p> : null}
                    <p className="text-xs text-muted-foreground">
                      {entry.actorName ?? "System"} · {new Date(entry.createdAt).toLocaleString("en-GB")}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </>
  );
}
