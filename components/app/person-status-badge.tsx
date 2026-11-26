import { Badge } from "@/components/ui/badge";

/** Deactivated people carry this badge everywhere they appear. */
export function PersonStatusBadge({ status }: { status: "invited" | "active" | "deactivated" }) {
  if (status === "active") return <Badge variant="secondary">Active</Badge>;
  if (status === "invited") return <Badge variant="outline">Invited</Badge>;
  return <Badge variant="destructive">Deactivated</Badge>;
}
