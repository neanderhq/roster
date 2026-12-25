import Link from "next/link";
import { Button } from "@/components/ui/button";
import { publisherSetupAvailable } from "@/lib/auth/publisher-admin";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Set up Neander Employee Directory & Leave", referrer: "no-referrer" } as const;
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const available = await publisherSetupAvailable().catch(() => null);
  if (available) return <SetupForm />;
  return <>
    <h1 className="auth-title">Set up Neander Employee Directory &amp; Leave</h1>
    <p className="auth-description">
      {available === null ? "Neander Employee Directory & Leave setup is temporarily unavailable." : "This workspace already has an HR administrator."}
    </p>
    <div className="auth-alt">
      <Button asChild variant="secondary"><Link href="/sign-in">Sign in</Link></Button>
    </div>
  </>;
}
