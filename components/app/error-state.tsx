"use client";

import { Button } from "@/components/ui/button";

export function ErrorState({
  title = "Something went wrong",
  description = "This page could not be loaded.",
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-xl border p-10 text-center">
      <p className="font-medium">{title}</p>
      <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
      {onRetry ? (
        <Button variant="outline" onClick={onRetry} className="mt-2">
          Try again
        </Button>
      ) : null}
    </div>
  );
}
