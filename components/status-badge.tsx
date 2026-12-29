import { Ban, CheckCircle2, Clock, Undo2, XCircle, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export type LeaveStatus = "pending" | "approved" | "rejected" | "withdrawn" | "cancelled";

const STATUS: Record<LeaveStatus, { label: string; icon: LucideIcon; tone?: "warning" | "success" | "critical" }> = {
  pending: { label: "Pending", icon: Clock, tone: "warning" },
  approved: { label: "Approved", icon: CheckCircle2, tone: "success" },
  rejected: { label: "Rejected", icon: XCircle, tone: "critical" },
  withdrawn: { label: "Withdrawn", icon: Undo2 },
  cancelled: { label: "Cancelled", icon: Ban },
};

/** Colour is never the only signal: every status has its own label and icon. */
export function StatusBadge({ status, className }: { status: LeaveStatus; className?: string }) {
  const { label, icon: Icon, tone } = STATUS[status];
  return (
    <Badge variant="secondary" tone={tone} data-status={status} className={className}>
      <Icon aria-hidden />
      {label}
    </Badge>
  );
}
