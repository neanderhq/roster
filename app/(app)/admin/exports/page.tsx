import { yearChoices } from "@/components/app/choices";
import { firstLeaveYear } from "@/features/balances/queries";
import { leaveYearsFrom } from "@/lib/years";
import { Panel, PanelBody } from "@/components/app/panel";
import { SectionHeader } from "@/components/app/section-header";
import { Button } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { listPeopleOptions } from "@/features/reports/queries";
import { BalancesExport, RequestsExport } from "./export-forms";

export const metadata = { title: "Exports" };

const BUSINESS_EXPORT = "/api/exports/business";

export default async function ExportsPage() {
  const viewer = await authorizePage(policies.exportCompanyReports);
  const { year } = await leavePageData();
  const people = await listPeopleOptions(viewer);
  const departmentOptions = await db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name);
  const yearOptions = yearChoices(leaveYearsFrom(await firstLeaveYear(), year), year);
  return (
    <>
      <SectionHeader title="Exports" description="CSV files for spreadsheets. The last row is a TOTAL that matches the screen it comes from." />
      <div className="flex flex-col gap-6">
        <Panel title="Leave requests" description="Every request that matches the filters, with its days, status and who decided it.">
          <PanelBody>
            <RequestsExport people={people} departments={departmentOptions} years={yearOptions} year={year} />
          </PanelBody>
        </Panel>

        <Panel title="Balances" description="Allowance, opening balance, adjustments, taken, upcoming and pending days, and what is available.">
          <PanelBody>
            <BalancesExport people={people} years={yearOptions} year={year} />
          </PanelBody>
        </Panel>

        <Panel title="Download full business export">
          <PanelBody className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              A ZIP file with company settings, departments, staff, holidays, entitlements, adjustments, every leave request and its history, balances and the audit log, plus a
              manifest with a checksum for each file. It can rebuild Neander Employee Directory & Leave in a new installation.
            </p>
            <p className="text-sm text-muted-foreground">
              Never included: passwords, sign-in sessions, reset or invitation tokens, the email outbox and import working files. Leave notes are included, so store the file as
              carefully as the app itself.
            </p>
            <p className="text-sm text-muted-foreground">We recommend downloading it once a month and keeping it in the company&apos;s own storage. Up to 5 downloads per hour.</p>
            <div>
              <Button asChild variant="outline">
                <a href={BUSINESS_EXPORT}>Download business export (ZIP)</a>
              </Button>
            </div>
          </PanelBody>
        </Panel>
      </div>
    </>
  );
}
