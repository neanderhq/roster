import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { checkExport, formatDifferences, readZip, verifyAgainstExport } from "../features/export/restore";
import { migrationDatabaseUrl } from "../lib/env";

/**
 * pnpm data:verify <zip>
 * Compares the database at MIGRATION_DATABASE_URL with an export. Exits 1 on any difference.
 */
async function main(): Promise<number> {
  const zipPath = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!zipPath) {
    console.error("Usage: pnpm data:verify roster-export-YYYY-MM-DD.zip");
    return 2;
  }
  const exp = checkExport(await readZip(zipPath));
  const client = new Client({ connectionString: migrationDatabaseUrl() });
  await client.connect();
  try {
    const differences = await verifyAgainstExport(client, exp);
    console.log(formatDifferences(differences));
    return differences.length === 0 ? 0 : 1;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "verify failed");
      process.exit(1);
    });
}
