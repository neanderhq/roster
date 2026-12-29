import { Badge } from "@/components/ui/badge";

/** Deactivated people carry this badge everywhere they appear. */
export function PersonStatusBadge({ status }: { status: "invited" | "active" | "deactivated" }) {
  if (status === "active") return <Badge tone="success">Active</Badge>;
  if (status === "invited") return <Badge tone="info">Invited</Badge>;
  return <Badge tone="critical">Deactivated</Badge>;
}
