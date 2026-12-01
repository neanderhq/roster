"use client";

import { Button } from "@/components/ui/button";

/** Shown when a save lost to someone else's edit: the newer values, and a way to take them. */
export function StaleSaveNotice({
  values,
  onReload,
}: {
  values: Array<{ label: string; value: string }>;
  onReload: () => void;
}) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border border-status-pending-fg/40 bg-status-pending-bg p-4 text-sm text-status-pending-fg">
      <p className="font-medium">Someone else changed this while you were editing.</p>
      <p>Your changes were not saved. The current values are:</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {values.map(({ label, value }) => (
          <div key={label} className="contents">
            <dt className="font-medium">{label}</dt>
            <dd>{value || "—"}</dd>
          </div>
        ))}
      </dl>
      <div>
        <Button variant="outline" onClick={onReload}>
          Load the current values
        </Button>
      </div>
    </div>
  );
}
