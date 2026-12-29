import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Fact, Facts, Panel, PanelBody, rowClass, rowLink } from "@/components/app/panel";
import { RecordName } from "@/components/app/record-name";
import { InitialsAvatar } from "@/components/house/initials-avatar";
import { Button } from "@/components/ui/button";
import { PersonStatusBadge } from "@/components/app/person-status-badge";
import { loadDirectoryProfile } from "@/features/directory/queries";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { loadBalance } from "@/features/balances/queries";
import { leavePageData } from "@/features/leave/page-data";
import { recentLeave } from "@/features/leave/queries";
import { LeavePanel } from "./leave-panel";

export const metadata = { title: "Directory profile" };

export default async function DirectoryPersonPage({ params }: { params: Promise<{ personId: string }> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const { personId } = await params;
  const profile = await loadDirectoryProfile(viewer, personId);
  if (!profile) notFound();
  const { person, reports, showLeave } = profile;
  const { today, year } = await leavePageData();
  const [balance, recent] = showLeave ? await Promise.all([loadBalance(person.id, year, today), recentLeave(person.id)]) : [null, []];
  return (
    <>
      <RecordName name={person.name} />
      <PageHeader title={person.name} status={viewer.role === "hr_admin" ? <PersonStatusBadge status={person.status} /> : undefined} description={person.email}
        action={
          person.status === "deactivated" ? undefined : (
            <Button asChild variant="outline">
              <Link href={`/directory?view=chart&person=${person.id}`}>Show in org chart</Link>
            </Button>
          )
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
                    "—"
                  )}
                </Fact>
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
      </div>
    </>
  );
}
