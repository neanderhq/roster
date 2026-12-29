import { PageHeader } from "@/components/app/page-header";
import { defaultReach, loadFallbackApproverChoices, loadSettings } from "@/features/settings/queries";
import { defaultFor } from "@/lib/allowance";
import { today } from "@/lib/dates/today";
import { supportedTimezones } from "@/lib/dates/timezones";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await authorizePage(policies.manageLeaveSettings);
  const [settings, approvers] = await Promise.all([loadSettings(), loadFallbackApproverChoices()]);
  const year = Number(today(settings.timezone).slice(0, 4));
  const reach = await defaultReach(year);
  return (
    <>
      <PageHeader title="Settings" description="Company name, time zone, default allowance and the fallback approver." />
      {settings.fallbackApproverId && !approvers.some((approver) => approver.id === settings.fallbackApproverId) ? (
        <p role="alert" className="mb-4 max-w-2xl rounded-lg bg-status-pending-bg p-3 text-sm text-status-pending-fg">
          The current fallback approver is no longer an active HR admin. Choose another one below.
        </p>
      ) : null}
      <SettingsForm
        version={settings.version}
        defaults={{
          companyName: settings.companyName,
          timezone: settings.timezone,
          defaultAnnualAllowance: settings.defaultAnnualAllowance,
          fallbackApproverId: settings.fallbackApproverId ?? "",
        }}
        timezones={supportedTimezones()}
        approvers={approvers}
        allowance={{ year, now: defaultFor(settings, year), reach }}
      />
    </>
  );
}
