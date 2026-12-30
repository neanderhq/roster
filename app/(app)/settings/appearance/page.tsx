import { SectionHeader } from "@/components/app/section-header";
import { requireUser } from "@/lib/authz/viewer";
import { ThemeChoice } from "./theme-choice";

export const metadata = { title: "Appearance" };

export default async function AppearancePage() {
  await requireUser();
  return (
    <>
      <SectionHeader title="Appearance" description="Remembered on this device only." />
      <ThemeChoice />
    </>
  );
}
