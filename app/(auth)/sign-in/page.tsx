import { publisherSetupAvailable } from "@/lib/auth/publisher-admin";
import { getEnv } from "@/lib/env";
import { SignInForm } from "./sign-in-form";

export const metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string; setup?: string }>;
}) {
  const { next, reset, setup } = await searchParams;
  const setupAvailable = Boolean(getEnv().DATABASE_URL) && await publisherSetupAvailable().catch(() => false);
  return <SignInForm next={next} passwordReset={reset === "1"} setupComplete={setup === "done"} setupAvailable={setupAvailable} />;
}
