import { ProfilePicture } from "@/components/app/picture-editor";
import { SectionHeader } from "@/components/app/section-header";
import { SettingRow, SettingRows } from "@/components/house/setting-row";
import { ROLE_LABELS } from "@/features/nav";
import { requireUser } from "@/lib/authz/viewer";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const viewer = await requireUser();
  const isHr = viewer.role === "hr_admin";
  return (
    <>
      <SectionHeader title="Profile" description={isHr ? "Your name, email and role are on your page in the Directory." : "HR looks after your name, email and role."} />
      <SettingRows>
        <SettingRow id="picture" label="Picture" help="Everyone who is signed in can see it. PNG, JPG or WebP, up to 20 MB.">
          <ProfilePicture id={viewer.userId} name={viewer.name} side={56} mayChange />
        </SettingRow>
        <SettingRow id="name" label="Name">{viewer.name}</SettingRow>
        <SettingRow id="email" label="Email" help="You sign in with this address.">{viewer.email}</SettingRow>
        <SettingRow id="role" label="Role">{ROLE_LABELS[viewer.role]}</SettingRow>
      </SettingRows>
    </>
  );
}
