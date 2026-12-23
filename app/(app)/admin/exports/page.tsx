import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { leavePageData } from "@/features/leave/page-data";
import { REQUEST_STATUSES } from "@/features/reports/filter";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { db } from "@/lib/db/client";
import { departments } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

export const metadata = { title: "Exports" };

const BUSINESS_EXPORT = "/api/exports/business";

const field = "h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

export default async function ExportsPage() {
  await authorizePage(policies.exportCompanyReports);
  const { year } = await leavePageData();
  const departmentOptions = await db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name);
  const years = [year - 1, year, year + 1];

  return (
    <>
      <PageHeader title="Exports" description="CSV files for spreadsheets. The last row is a TOTAL that matches the screen it comes from." />
      <div className="flex flex-col gap-6">
        <section aria-labelledby="export-requests" className="flex flex-col gap-3 rounded-xl border bg-card p-6">
          <h2 id="export-requests" className="text-base font-semibold">
            Leave requests
          </h2>
          <p className="text-sm text-muted-foreground">Every request that matches the filters, with its days, status and who decided it.</p>
          <form method="get" action="/api/exports/requests" className="flex flex-col gap-3">
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-6 sm:gap-y-2">
              <legend className="mb-1 text-sm font-medium">Status</legend>
              {REQUEST_STATUSES.map((status) => (
                <label key={status} className="flex items-center gap-2 text-sm capitalize">
                  <input type="checkbox" name="status" value={status} />
                  {status}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm">
                Department
                <select name="dept" className={field} defaultValue="">
                  <option value="">All departments</option>
                  {departmentOptions.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Leave year
                <select name="year" className={field} defaultValue={String(year)}>
                  <option value="">All years</option>
                  {years.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                From
                <input type="date" name="from" className={field} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                To
                <input type="date" name="to" className={field} />
              </label>
              <button type="submit" className={cn(buttonVariants())}>
                Download requests CSV
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="export-balances" className="flex flex-col gap-3 rounded-xl border bg-card p-6">
          <h2 id="export-balances" className="text-base font-semibold">
            Balances
          </h2>
          <p className="text-sm text-muted-foreground">Allowance, opening balance, adjustments, taken, upcoming and pending days, and what is available, for everyone.</p>
          <form method="get" action="/api/exports/balances" className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              Leave year
              <select name="year" className={field} defaultValue={String(year)}>
                {years.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={cn(buttonVariants())}>
              Download balances CSV
            </button>
          </form>
        </section>

        <section aria-labelledby="export-business" className="flex flex-col gap-3 rounded-xl border bg-card p-6">
          <h2 id="export-business" className="text-base font-semibold">
            Download full business export
          </h2>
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
            <a href={BUSINESS_EXPORT} className={cn(buttonVariants())}>
              Download business export (ZIP)
            </a>
          </div>
        </section>
      </div>
    </>
  );
}
