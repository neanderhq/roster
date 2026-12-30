import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Page not found" };

/** The one page for a missing record and for every permission failure, so neither is distinguishable. */
export default function NotFound() {
  return (
    <div data-panel="" className="flex flex-col items-center px-6 py-16 text-center">
      <span aria-hidden="true" className="mb-3 grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
        <FileQuestion className="size-5" strokeWidth={1.65} />
      </span>
      <h1 className="text-xl leading-7 font-semibold">Page not found</h1>
      <p className="mt-1 text-sm text-muted-foreground">This page does not exist, or you do not have access to it.</p>
      <Button asChild variant="outline" className="mt-4">
        <Link href="/">Back to the dashboard</Link>
      </Button>
    </div>
  );
}
