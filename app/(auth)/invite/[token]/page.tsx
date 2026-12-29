import { lookupInvitation } from "@/features/staff/service";
import { AuthPage } from "@/components/app/auth-page";
import { AuthMessage } from "@/components/house/auth";
import { AcceptForm } from "./accept-form";

export const metadata = { title: "Accept invitation" };

const INVALID = "This invitation link is no longer valid. Ask HR for a new one.";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Unknown, expired, used and revoked tokens all show the same message.
  const invitation = await lookupInvitation(token).catch(() => null);
  if (!invitation) {
    return (
      <AuthPage title="Invitation" description="This is where you accept an invitation to your company’s staff directory.">
        <AuthMessage>{INVALID}</AuthMessage>
      </AuthPage>
    );
  }
  return <AcceptForm token={token} name={invitation.name} email={invitation.email} />;
}
