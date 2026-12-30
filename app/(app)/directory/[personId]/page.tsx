import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { ProfilePicture } from "@/components/app/picture-editor";
import { RecordName } from "@/components/app/record-name";
import { Button } from "@/components/ui/button";
import { authorizePage } from "@/lib/authz/page";
import { policies } from "@/lib/authz/policies";
import { EditPerson } from "./edit-person";
import { editProps, loadProfile, ProfileBody, profileStatus } from "./profile";

export { profileMetadata as generateMetadata } from "./profile";

export default async function DirectoryPersonPage({ params }: { params: Promise<{ personId: string }> }) {
  const viewer = await authorizePage(policies.viewDirectory);
  const profile = await loadProfile(viewer, (await params).personId);
  if (!profile) notFound();
  const { person } = profile;
  const edit = editProps(profile);
  return (
    <>
      <RecordName name={person.name} />
      <div className="flex items-start gap-4 max-sm:flex-col">
        <ProfilePicture id={person.id} name={person.name} side={72} mayChange={policies.changePicture.check(viewer, { personId: person.id })} />
        <div className="min-w-0 flex-1 max-sm:w-full">
      <PageHeader
        title={person.name}
        status={profileStatus(profile)}
        description={person.email}
        action={
          <>
            {person.status === "deactivated" ? null : (
              <Button asChild variant="outline">
                <Link href={`/directory?view=chart&person=${person.id}`}>Show in org chart</Link>
              </Button>
            )}
            {edit ? <EditPerson {...edit} /> : null}
          </>
        }
      />
        </div>
      </div>
      <ProfileBody profile={profile} />
    </>
  );
}
