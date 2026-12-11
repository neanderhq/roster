import Link from "next/link";
import { publisherSetupAvailable } from "@/lib/auth/publisher-admin";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Set up Roster", referrer: "no-referrer" } as const;
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const available = await publisherSetupAvailable().catch(() => null);
  if (available) return <SetupForm />;
  return <>
    <h1 className="text-2xl font-semibold tracking-tight">Set up Roster</h1>
    <p className="text-sm text-muted-foreground">
      {available === null ? "Roster setup is temporarily unavailable." : "This workspace already has an HR administrator."}
    </p>
    <Link href="/sign-in" className="text-sm underline">Sign in</Link>
  </>;
}
