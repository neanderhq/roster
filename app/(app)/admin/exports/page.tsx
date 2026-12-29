import { FilterCheck, FilterDate, FilterSelect } from "@/components/app/filters";
import { Panel, PanelBody } from "@/components/app/panel";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { REQUEST_STATUSES } from "@/features/reports/filter";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";

export const metadata = { title: "Exports" };

const BUSINESS_EXPORT = "/api/exports/business";

export default async function ExportsPage() {
  await authorizePage(policies.exportCompanyReports);
  const { year } = await leavePageData();
  const departmentOptions = await db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name);
  const years = [year - 1, year, year + 1];

  return (
    <>
      <PageHeader title="Exports" description="CSV files for spreadsheets. The last row is a TOTAL that matches the screen it comes from." />
      <div className="flex flex-col gap-6">
        <Panel title="Leave requests" description="Every request that matches the filters, with its days, status and who decided it.">
          <PanelBody>
            <form method="get" action="/api/exports/requests" className="flex flex-col gap-3">
              <fieldset className="flex flex-wrap items-center gap-x-5">
                <legend className="sr-only">Status</legend>
                {REQUEST_STATUSES.map((status) => (
                  <FilterCheck key={status} name="status" value={status}>
                    {status}
                  </FilterCheck>
                ))}
              </fieldset>
              <div className="flex flex-wrap items-center gap-2">
                <FilterSelect name="dept" aria-label="Department" defaultValue="">
                  <option value="">All departments</option>
                  {departmentOptions.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </FilterSelect>
                <FilterSelect name="year" aria-label="Leave year" defaultValue={String(year)}>
                  <option value="">All years</option>
                  {years.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </FilterSelect>
                <FilterDate name="from" label="From" />
                <FilterDate name="to" label="To" />
                <Button type="submit" variant="outline">
                  Download requests CSV
                </Button>
              </div>
            </form>
          </PanelBody>
        </Panel>

        <Panel title="Balances" description="Allowance, opening balance, adjustments, taken, upcoming and pending days, and what is available, for everyone.">
          <PanelBody>
            <form method="get" action="/api/exports/balances" className="flex flex-wrap items-center gap-2">
              <FilterSelect name="year" aria-label="Leave year" defaultValue={String(year)}>
                {years.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </FilterSelect>
              <Button type="submit" variant="outline">
                Download balances CSV
              </Button>
            </form>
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
