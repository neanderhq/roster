import Link from "next/link";
import { Fact, Facts, Panel, PanelBody, rowClass, rowLink } from "@/components/app/panel";
import { PersonAvatar } from "@/components/app/person-avatar";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { loadDirectoryProfile } from "@/features/directory/queries";
import { formatDate, formatWeekdays } from "@/lib/dates/format";
import { emailIsOff } from "@/lib/email/state";
import type { Viewer } from "@/lib/authz/viewer";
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
import { InvitePanel } from "./invite-panel";
import { LeavePanel } from "./leave-panel";

/** Everything a profile shows, for its page and its drawer. Null when the viewer may not see this person. */
export async function loadProfile(viewer: Viewer, personId: string) {
  const profile = await loadDirectoryProfile(viewer, personId);
  if (!profile) return null;
  const { person, showLeave } = profile;
  const { today, year, timezone } = await leavePageData();
  const [balance, recent] = showLeave ? await Promise.all([loadBalance(person.id, year, today), recentLeave(person.id)]) : [null, []];
  const staff = policies.manageStaff.check(viewer) ? await forHr(viewer, person.id) : null;
  return { ...profile, timezone, balance, recent, staff };
}
/** What a person's page and drawer are called in the browser tab. */
export async function profileMetadata({ params }: { params: Promise<{ personId: string }> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const profile = await loadDirectoryProfile(viewer, (await params).personId);
  return { title: profile?.person.name ?? "Page not found" };
}
export type Profile = NonNullable<Awaited<ReturnType<typeof loadProfile>>>;

export const profileStatus = ({ person, staff }: Profile) => (staff ? <PersonStatusBadge status={person.status} invitation={staff.member.invitation} /> : undefined);

/** What the Edit form needs, or null for everyone who is not HR. */
export function editProps({ person, staff }: Profile) {
  if (!staff) return null;
  const { member } = staff;
  return {
    userId: person.id,
    version: member.version,
    defaults: {
      name: member.name,
      email: member.email,
      jobTitle: member.jobTitle ?? "",
      departmentId: member.departmentId ?? "",
      managerId: member.managerId ?? "",
      role: member.role as Role,
      workingWeekdays: member.workingWeekdays,
      startDate: member.startDate ?? "",
    },
    departments: staff.options.departments,
    managers: staff.managers,
  };
}

export function ProfileBody({ profile: { person, reports, showLeave, timezone, balance, recent, staff } }: { profile: Profile }) {
  return (
    <div className="flex flex-col gap-6">
          <Panel title="Work">
            <PanelBody>
              <Facts row>
                <Fact label="Job title">{person.jobTitle ?? "—"}</Fact>
                <Fact label="Department">{person.department ?? "—"}</Fact>
                <Fact label="Email">{person.email}</Fact>
                <Fact label="Manager">
                  {person.managerId && person.managerName ? (
                    <Link scroll={false} href={`/directory/${person.managerId}`} className="inline-flex items-center gap-2 font-medium underline-offset-4 hover:underline">
                      <PersonAvatar id={person.managerId} name={person.managerName} size="tiny" />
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
                  <PersonAvatar id={report.id} name={report.name} size="small" />
                  <Link scroll={false} href={`/directory/${report.id}`} className={rowLink}>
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
              <InvitePanel userId={person.id} name={person.name} version={staff.member.version} state={staff.member.invitation ?? "cancelled"} delivery={staff.invitation?.delivery ?? "unsent"} expires={staff.invitation ? new Date(staff.invitation.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: timezone }) : null} />
            ) : null}
            <AccessPanel
              userId={person.id}
              name={person.name}
              version={staff.member.version}
              deactivated={person.status === "deactivated"}
              canReset={staff.canReset}
              openLeave={staff.openLeave}
              reports={reports}
              managers={staff.managers}
              defaultManagerId={person.managerId}
            />
            <Activity entries={staff.activity} />
          </>
        ) : null}
    </div>
  );
}

/** What only HR sees and changes. Asked for after the policy check, never for anyone else. */
async function forHr(viewer: Viewer, personId: string) {
  const [member, options, managers, invitation, activity, openLeave] = await Promise.all([
    loadStaffMember(personId),
    loadStaffMember(personId).then((person) => loadInviteOptions(person?.departmentId)),
    loadManagerChoices(personId),
    loadOpenInvitation(personId),
    loadStaffActivity(personId),
    loadOpenLeave(personId),
  ]);
  return member ? { member, canReset: emailIsOff() && member.status === "active" && personId !== viewer.userId, options, managers, invitation, activity, openLeave } : null;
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
