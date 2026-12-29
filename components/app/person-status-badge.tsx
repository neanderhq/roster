import { Badge } from "@/components/ui/badge";

type Status = "invited" | "active" | "deactivated";
type Invitation = "open" | "expired" | "cancelled" | null;

/** Where someone stands. An invitation that no longer works says so, because HR has to act on it. */
export function PersonStatusBadge({ status, invitation }: { status: Status; /** For people who have not joined: how their newest invitation stands. */ invitation?: Invitation }) {
  if (status === "active") return <Badge tone="success">Active</Badge>;
  if (status === "deactivated") return <Badge tone="critical">Deactivated</Badge>;
  if (invitation === "expired") return <Badge tone="warning">Invitation expired</Badge>;
  if (invitation === "cancelled") return <Badge tone="warning">Invitation cancelled</Badge>;
  return <Badge tone="info">Invited</Badge>;
}
