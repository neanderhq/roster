"use client";

import { ErrorState, useErrorTitle } from "@/components/app/error-state";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useErrorTitle();
  return <ErrorState onRetry={reset} />;
}
