"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { PRODUCT_NAME } from "@/components/app/brand";
import { Button } from "@/components/ui/button";

/** Names a failed page in the browser tab, for as long as it is shown. */
export function useErrorTitle() {
  useEffect(() => {
    const before = document.title;
    const failed = `Something went wrong · ${PRODUCT_NAME}`;
    document.title = failed;
    // After a move to another page the tab already has that page's title.
    return () => {
      if (document.title === failed) document.title = before;
    };
  }, []);
}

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
    <div role="alert" data-panel="" className="flex flex-col items-center px-6 py-12 text-center">
      <span aria-hidden="true" className="mb-3 grid size-10 place-items-center rounded-full bg-status-rejected-bg text-status-rejected-fg">
        <TriangleAlert className="size-5" strokeWidth={1.65} />
      </span>
      <p className="text-base leading-6 font-semibold">{title}</p>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>
      {onRetry ? (
        <Button variant="outline" onClick={onRetry} className="mt-4">
          Try again
        </Button>
      ) : null}
    </div>
  );
}
