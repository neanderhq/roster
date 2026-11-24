export async function register(): Promise<void> {
  // Edge bundles must not load pg; migrations only run in the Node.js server.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runMigrations } = await import("./lib/db/migrate");
  await runMigrations();
}
