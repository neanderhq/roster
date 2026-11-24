import { Ban, CheckCircle2, Clock, Undo2, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type LeaveStatus = "pending" | "approved" | "rejected" | "withdrawn" | "cancelled";

const STATUS: Record<LeaveStatus, { label: string; icon: LucideIcon; className: string }> = {
  pending: { label: "Pending", icon: Clock, className: "bg-status-pending-bg text-status-pending-fg" },
  approved: { label: "Approved", icon: CheckCircle2, className: "bg-status-approved-bg text-status-approved-fg" },
  rejected: { label: "Rejected", icon: XCircle, className: "bg-status-rejected-bg text-status-rejected-fg" },
  withdrawn: { label: "Withdrawn", icon: Undo2, className: "bg-status-neutral-bg text-status-neutral-fg" },
  cancelled: { label: "Cancelled", icon: Ban, className: "bg-status-neutral-bg text-status-neutral-fg" },
};

/** Colour is never the only signal: every status has its own label and icon. */
export function StatusBadge({ status, className }: { status: LeaveStatus; className?: string }) {
  const { label, icon: Icon, className: tone } = STATUS[status];
  return (
    <span
      data-status={status}
      className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", tone, className)}
    >
      <Icon aria-hidden className="size-3" />
      {label}
    </span>
  );
}
