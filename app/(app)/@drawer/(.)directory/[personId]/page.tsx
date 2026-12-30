import Link from "next/link";
import { notFound } from "next/navigation";
import { ProfilePicture } from "@/components/app/picture-editor";
import { Button } from "@/components/ui/button";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { editProps, loadProfile, ProfileBody, profileStatus } from "../../../directory/[personId]/profile";
import { ProfilePeek } from "../../../directory/[personId]/profile-drawer";

export { profileMetadata as generateMetadata } from "../../../directory/[personId]/profile";

/** A person opened from inside the app: the same profile as its page, over the page it was opened from. */
export default async function ProfileInDrawer({ params }: { params: Promise<{ personId: string }> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const profile = await loadProfile(viewer, (await params).personId);
  if (!profile) notFound();
  const { person } = profile;
  return (
    <ProfilePeek
      key={person.id}
      name={person.name}
      email={person.email}
      picture={<ProfilePicture id={person.id} name={person.name} mayChange={policies.changePicture.check(viewer, { personId: person.id })} />}
      status={profileStatus(profile)}
      edit={editProps(profile)}
      actions={
        person.status === "deactivated" ? null : (
          <Button asChild variant="outline">
            <Link href={`/directory?view=chart&person=${person.id}`}>Show in org chart</Link>
          </Button>
        )
      }
    >
      <ProfileBody profile={profile} />
    </ProfilePeek>
  );
}
