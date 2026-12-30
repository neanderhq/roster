"use client";

import { AuthPage } from "@/components/app/auth-page";
import { useErrorTitle } from "@/components/app/error-state";
import { Button } from "@/components/ui/button";

/** A page outside the workspace that could not be shown. Inside it app/(app)/error.tsx keeps the side panel. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useErrorTitle();
  return (
    <AuthPage title="Something went wrong" description="This page could not be loaded.">
      <Button onClick={reset}>Try again</Button>
    </AuthPage>
  );
}
