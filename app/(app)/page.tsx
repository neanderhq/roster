import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { requireUser } from "@/lib/authz/viewer";

export const metadata = { title: "Dashboard" };

function Section({ title, children }: { title: string; children: string }) {
  return (
    <section aria-labelledby={`${title}-heading`} className="flex flex-col gap-3">
      <h2 id={`${title}-heading`} className="text-lg font-semibold">
        {title}
      </h2>
      <EmptyState title="Nothing to show yet" description={children} />
    </section>
  );
}

export default async function Dashboard() {
  const viewer = await requireUser();
  const firstName = viewer.name.split(" ")[0];
  return (
    <>
      <PageHeader title={`Hello, ${firstName}`} description="Your leave, your team and what needs attention." />
      <div className="flex flex-col gap-8">
        <Section title="My leave">Your balances and next leave appear here.</Section>
        {viewer.role !== "employee" ? <Section title="Approvals">Requests waiting for your decision appear here.</Section> : null}
        {viewer.role === "hr_admin" ? <Section title="HR">Failed emails and pending invitations appear here.</Section> : null}
      </div>
    </>
  );
}
