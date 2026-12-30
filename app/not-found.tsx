import Link from "next/link";
import { AuthPage } from "@/components/app/auth-page";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Page not found" };

/** An address the app does not have. Missing records inside the workspace use app/(app)/not-found.tsx. */
export default function NotFound() {
  return (
    <AuthPage title="Page not found" description="This page does not exist, or you do not have access to it.">
      <Button asChild>
        <Link href="/">Back to the dashboard</Link>
      </Button>
    </AuthPage>
  );
}
