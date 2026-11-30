import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { checkExport, readZip, restoreExport, RestoreRefused } from "../features/export/restore";
import { migrationDatabaseUrl } from "../lib/env";

/**
 * pnpm data:restore <zip> [--send-invites] [--yes]
 * Restores a business export into the empty, migrated database at MIGRATION_DATABASE_URL.
 */
async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const zipPath = args.find((arg) => !arg.startsWith("--"));
  if (!zipPath) {
    console.error("Usage: pnpm data:restore roster-export-YYYY-MM-DD.zip [--send-invites] [--yes]");
    return 2;
  }
  const exp = checkExport(await readZip(zipPath));
  console.log(`Export checked: generated ${exp.manifest.generatedAt}, schema ${exp.manifest.schemaVersion.slice(0, 12)}`);

  const url = migrationDatabaseUrl();
  const target = new URL(url);
  const database = target.pathname.slice(1);
  console.log(`Target: host ${target.hostname}, database ${database}`);
  if (!args.includes("--yes")) {
    if (!process.stdin.isTTY) {
      console.error("Refusing without --yes when not run interactively.");
      return 1;
    }
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question(`Type the database name (${database}) to restore into it: `);
    prompt.close();
    if (answer.trim() !== database) {
      console.error("Cancelled.");
      return 1;
    }
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const summary = await restoreExport(client, exp);
    for (const [name, rows] of Object.entries(summary)) console.log(`${name.padEnd(28)} ${rows}`);
    console.log("Restore committed. Set the fallback approver in Settings once an HR admin has signed in.");
  } finally {
    await client.end();
  }

  if (args.includes("--send-invites")) {
    // The invitation services use the application connection; point it at the restored database.
    process.env.DATABASE_URL = url;
    const { sendRestoreInvites } = await import("../features/export/invites");
    const result = await sendRestoreInvites();
    console.log(`Invitations: ${result.invited} created, ${result.sent} sent, ${result.failed} not sent yet (they stay in the outbox).`);
    const { pool } = await import("../lib/db/client");
    await pool().end();
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof RestoreRefused ? `Refused: ${error.message}` : error instanceof Error ? error.message : "restore failed");
      process.exit(1);
    });
}
