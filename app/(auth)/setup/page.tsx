import Link from "next/link";
import { AuthPage } from "@/components/app/auth-page";
import { Button } from "@/components/ui/button";
import { publisherSetupAvailable } from "@/lib/auth/publisher-admin";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Set up Neander Employee Directory & Leave", referrer: "no-referrer" } as const;
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const available = await publisherSetupAvailable().catch(() => null);
  if (available) return <SetupForm />;
  return (
    <AuthPage
      title="Set up Neander Employee Directory & Leave"
      description={available === null ? "Neander Employee Directory & Leave setup is temporarily unavailable." : "This workspace already has an HR administrator."}
    >
      <Button asChild variant="secondary">
        <Link href="/sign-in">Sign in</Link>
      </Button>
    </AuthPage>
  );
}
