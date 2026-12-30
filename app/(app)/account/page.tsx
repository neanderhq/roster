import { PageHeader } from "@/components/app/page-header";
import { Fact, Facts, Panel, PanelBody } from "@/components/app/panel";
import { ProfilePicture } from "@/components/app/picture-editor";
import { ROLE_LABELS } from "@/features/nav";
import { requireUser } from "@/lib/authz/viewer";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = { title: "Your account" };

export default async function AccountPage() {
  const viewer = await requireUser();
  return (
    <>
      <PageHeader title="Your account" description="Your sign-in details. Only you can change these." />
      <div className="flex max-w-2xl flex-col gap-6">
        <Panel title="Profile">
          <PanelBody className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              <ProfilePicture id={viewer.userId} name={viewer.name} mayChange />
              <p className="text-muted-foreground">Click your picture to change it.</p>
            </div>
            <Facts>
              <Fact label="Name">{viewer.name}</Fact>
              <Fact label="Email">{viewer.email}</Fact>
              <Fact label="Role">{ROLE_LABELS[viewer.role]}</Fact>
            </Facts>
          </PanelBody>
        </Panel>
        <Panel title="Password" description="Changing it signs you out on every other device.">
          <PanelBody>
            <ChangePasswordForm />
          </PanelBody>
        </Panel>
      </div>
    </>
  );
}
