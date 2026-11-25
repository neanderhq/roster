import { requireUser } from "@/lib/authz/viewer";

// Placeholder until Phase 4 builds the real shell.
export default async function Home() {
  const viewer = await requireUser();
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-semibold tracking-tight">Roster</h1>
      <p>Signed in as {viewer.name}</p>
      <a href="/account" className="text-sm underline underline-offset-4">
        Account
      </a>
      <form method="post" action="/sign-out">
        <button type="submit" className="text-sm underline underline-offset-4">
          Sign out
        </button>
      </form>
    </main>
  );
}
