import Link from "next/link";

/** The one page for a missing record and for every permission failure, so neither is distinguishable. */
export default function NotFound() {
  return (
    <div className="flex flex-col items-start gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-muted-foreground">This page does not exist, or you do not have access to it.</p>
      <Link href="/" className="text-sm underline underline-offset-4">
        Back to the dashboard
      </Link>
    </div>
  );
}
