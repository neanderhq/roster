import { pathToFileURL } from "node:url";
import { migrationDatabaseUrl } from "../lib/env";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

/**
 * Creates the first HR admin and prints the invite link to stdout. Sends no email, so a
 * fresh installation does not depend on the email domain being ready. Refuses when any
 * HR admin already exists.
 */
async function main(): Promise<number> {
  const email = argument("email");
  const name = argument("name");
  if (!email || !name) {
    console.error('Usage: pnpm admin:bootstrap --email you@example.com --name "Your Name"');
    return 2;
  }
  // The script connects as the owner role, like the migrator.
  process.env.DATABASE_URL = migrationDatabaseUrl();

  const { sql } = await import("drizzle-orm");
  const { withTransaction } = await import("../lib/db/tx");
  const { createInvite } = await import("../features/staff/service");
  const { appLink } = await import("../lib/email/links");

  const outcome = await withTransaction(async (tx) => {
    const existing = await tx.execute(sql`SELECT 1 FROM "user" WHERE role = 'hr_admin' LIMIT 1`);
    if (existing.rows.length > 0) return null;
    return createInvite(tx, null, { name, email, role: "hr_admin" }, { sendEmail: false });
  });
  if (!outcome) {
    console.error("An HR admin already exists. Use the app to invite more people.");
    return 1;
  }
  console.log(appLink(`/invite/${outcome.token}`));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "bootstrap failed");
      process.exit(1);
    });
}

export { main };
