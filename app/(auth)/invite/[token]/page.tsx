import { lookupInvitation } from "@/features/staff/service";
import { AcceptForm } from "./accept-form";

export const metadata = { title: "Accept invitation" };

const INVALID = "This invitation link is no longer valid. Ask HR for a new one.";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Unknown, expired, used and revoked tokens all show the same message.
  const invitation = await lookupInvitation(token).catch(() => null);
  if (!invitation) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Invitation</h1>
        <p role="alert">{INVALID}</p>
      </>
    );
  }
  return <AcceptForm token={token} name={invitation.name} email={invitation.email} />;
}
