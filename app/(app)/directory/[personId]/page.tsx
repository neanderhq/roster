import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Fact, Facts, Panel, PanelBody, rowClass, rowLink } from "@/components/app/panel";
import { RecordName } from "@/components/app/record-name";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { Button } from "@/components/ui/button";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { loadDirectoryProfile } from "@/features/directory/queries";
import { formatDate, formatWeekdays } from "@/lib/dates/format";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { loadBalance } from "@/features/balances/queries";
import { leavePageData } from "@/features/leave/page-data";
import { loadOpenLeave } from "@/features/leave/leaver";
import { recentLeave } from "@/features/leave/queries";
import { ROLE_LABELS } from "@/features/nav";
import { loadInviteOptions, loadManagerChoices, loadOpenInvitation, loadStaffActivity, loadStaffMember } from "@/features/staff/queries";
import type { Role } from "@/lib/auth/permissions";
import { NoManager } from "../person-form";
import { AccessPanel } from "./access-panel";
import { EditPerson } from "./edit-person";
import { InvitePanel } from "./invite-panel";
import { LeavePanel } from "./leave-panel";

export const metadata = { title: "Directory profile" };

export default async function DirectoryPersonPage({ params }: { params: Promise<{ personId: string }> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const { personId } = await params;
  const profile = await loadDirectoryProfile(viewer, personId);
  if (!profile) notFound();
  const { person, reports, showLeave } = profile;
  const { today, year, timezone } = await leavePageData();
  const [balance, recent] = showLeave ? await Promise.all([loadBalance(person.id, year, today), recentLeave(person.id)]) : [null, []];
  const staff = policies.manageStaff.check(viewer) ? await forHr(person.id) : null;
  return (
    <>
      <RecordName name={person.name} />
      <PageHeader title={person.name} status={viewer.role === "hr_admin" ? <PersonStatusBadge status={person.status} invitation={staff?.member.invitation} /> : undefined} description={person.email}
        action={
          <>
            {person.status === "deactivated" ? null : (
              <Button asChild variant="outline">
                <Link href={`/directory?view=chart&person=${person.id}`}>Show in org chart</Link>
              </Button>
            )}
            {staff ? (
              <EditPerson
                userId={person.id}
                version={staff.member.version}
                defaults={{
                  name: staff.member.name,
                  email: staff.member.email,
                  jobTitle: staff.member.jobTitle ?? "",
                  departmentId: staff.member.departmentId ?? "",
                  managerId: staff.member.managerId ?? "",
                  role: staff.member.role as Role,
                  workingWeekdays: staff.member.workingWeekdays,
                  startDate: staff.member.startDate ?? "",
                }}
                departments={staff.options.departments}
                managers={staff.managers}
              />
            ) : null}
          </>
        }
      />
      <div className="flex flex-col gap-6">
          <Panel title="Work">
            <PanelBody>
              <Facts row>
                <Fact label="Job title">{person.jobTitle ?? "—"}</Fact>
                <Fact label="Department">{person.department ?? "—"}</Fact>
                <Fact label="Email">{person.email}</Fact>
                <Fact label="Manager">
                  {person.managerId && person.managerName ? (
                    <Link href={`/directory/${person.managerId}`} className="inline-flex items-center gap-2 font-medium underline-offset-4 hover:underline">
                      <InitialsAvatar id={person.managerId} name={person.managerName} size="tiny" />
                      {person.managerName}
                    </Link>
                  ) : (
                    staff && person.status !== "deactivated" ? <NoManager /> : "—"
                  )}
                </Fact>
                {staff ? <Fact label="Role">{ROLE_LABELS[staff.member.role as Role] ?? staff.member.role}</Fact> : null}
                {staff ? <Fact label="Start date">{staff.member.startDate ? formatDate(staff.member.startDate) : "—"}</Fact> : null}
                {staff ? <Fact label="Working days">{formatWeekdays(staff.member.workingWeekdays)}</Fact> : null}
              </Facts>
            </PanelBody>
          </Panel>
          <Panel title="Direct reports">
            <ul data-panel-list="">
              {reports.map((report) => (
                <li key={report.id} className={rowClass}>
                  <InitialsAvatar id={report.id} name={report.name} size="small" />
                  <Link href={`/directory/${report.id}`} className={rowLink}>
                    {report.name}
                  </Link>
                </li>
              ))}
              {reports.length === 0 ? <li className="text-muted-foreground">No direct reports</li> : null}
            </ul>
          </Panel>
        {showLeave ? <LeavePanel balance={balance} recent={recent} /> : null}
        {staff ? (
          <>
            {person.status === "invited" ? (
              <InvitePanel userId={person.id} name={person.name} version={staff.member.version} state={staff.member.invitation ?? "cancelled"} expires={staff.invitation ? new Date(staff.invitation.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: timezone }) : null} />
            ) : null}
            <AccessPanel
              userId={person.id}
              name={person.name}
              version={staff.member.version}
              deactivated={person.status === "deactivated"}
              openLeave={staff.openLeave}
              reports={reports}
              managers={staff.managers}
              defaultManagerId={person.managerId}
            />
            <Activity entries={staff.activity} />
          </>
        ) : null}
      </div>
    </>
  );
}

/** What only HR sees and changes. Asked for after the policy check, never for anyone else. */
async function forHr(personId: string) {
  const [member, options, managers, invitation, activity, openLeave] = await Promise.all([
    loadStaffMember(personId),
    loadInviteOptions(),
    loadManagerChoices(personId),
    loadOpenInvitation(personId),
    loadStaffActivity(personId),
    loadOpenLeave(personId),
  ]);
  return member ? { member, options, managers, invitation, activity, openLeave } : null;
}

function describe(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  return Object.entries(value as Record<string, unknown>)
    .map(([key, v]) => `${key}: ${v === null ? "none" : String(v)}`)
    .join(", ");
}

function Activity({ entries }: { entries: Awaited<ReturnType<typeof loadStaffActivity>> }) {
  return (
    <Panel title="Activity" description="Changes to this person. Only HR sees this.">
      {entries.length === 0 ? (
        <PanelBody className="text-muted-foreground">No recorded changes yet.</PanelBody>
      ) : (
        <ol data-panel-list="">
          {entries.map((entry) => (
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
  );
}
