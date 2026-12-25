import { Button } from "@react-email/button";
import { Text } from "@react-email/text";
import { z } from "zod";
import { EmailLayout } from "./layout";

export const invitationPayloadSchema = z.object({
  inviter: z.string().min(1).max(120),
  /** Built with appLink("/invite/<token>"). */
  link: z.string().min(1),
});

export type InvitationPayload = z.infer<typeof invitationPayloadSchema>;

export function InvitationEmail({ inviter, link }: InvitationPayload) {
  return (
    <EmailLayout preview={`${inviter} invited you to Neander Employee Directory & Leave`}>
      <Text>{inviter} invited you to Neander Employee Directory & Leave.</Text>
      <Button
        href={link}
        style={{ backgroundColor: "#111827", color: "#ffffff", padding: "10px 16px", borderRadius: "6px", textDecoration: "none" }}
      >
        Set up your account
      </Button>
      <Text style={{ fontSize: "13px", color: "#6b7280" }}>This invitation expires in 7 days.</Text>
    </EmailLayout>
  );
}

InvitationEmail.PreviewProps = {
  inviter: "Hana Tesfaye",
  link: "https://roster.example.com/invite/example-token",
} satisfies InvitationPayload;

export default InvitationEmail;
