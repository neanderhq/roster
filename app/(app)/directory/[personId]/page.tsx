import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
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
      <PageHeader
        title={person.name}
        description={person.email}
        action={viewer.role === "hr_admin" ? <PersonStatusBadge status={person.status} /> : undefined}
      />
      <div className="flex flex-col gap-8">
        <section aria-labelledby="work-heading" className="flex max-w-xl flex-col gap-3">
          <h2 id="work-heading" className="text-base font-semibold">
            Work
          </h2>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Job title</dt>
              <dd className="text-sm">{person.jobTitle ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Department</dt>
              <dd className="text-sm">{person.department ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Email</dt>
              <dd className="break-words text-sm">{person.email}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Manager</dt>
              <dd className="text-sm">
                {person.managerId && person.managerName ? (
                  <Link href={`/directory/${person.managerId}`} className="underline underline-offset-4">
                    {person.managerName}
                  </Link>
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="reports-heading" className="flex max-w-xl flex-col gap-3">
          <h2 id="reports-heading" className="text-base font-semibold">
            Direct reports
          </h2>
          {reports.length === 0 ? (
            <p className="text-sm text-muted-foreground">No direct reports</p>
          ) : (
            <ul className="flex flex-col gap-0 sm:gap-2">
              {reports.map((report) => (
                <li key={report.id} className="flex min-h-11 items-center sm:min-h-0">
                  <Link href={`/directory/${report.id}`} className="text-sm underline underline-offset-4">
                    {report.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        {showLeave ? <LeavePanel balance={balance} recent={recent} /> : null}
      </div>
    </>
  );
}
