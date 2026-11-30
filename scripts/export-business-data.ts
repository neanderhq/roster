import { createWriteStream } from "node:fs";
import { finished } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import archiver from "archiver";
import { Client } from "pg";
import { buildBusinessExport } from "../features/export/build";
import { migrationDatabaseUrl } from "../lib/env";

/** Writes the business export of `url` to `out`. Shared with the restore drill tests. */
export async function exportToFile(url: string, out: string, exportedBy = "script:data:export") {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const zip = archiver("zip", { zlib: { level: 6 } });
    const file = createWriteStream(out);
    zip.pipe(file);
    const manifest = await buildBusinessExport(zip, { client, exportedBy });
    await finished(file);
    return manifest;
  } finally {
    await client.end();
  }
}

/** pnpm data:export --out roster-export.zip (owner connection: MIGRATION_DATABASE_URL). */
async function main(): Promise<number> {
  const index = process.argv.indexOf("--out");
  const out = index === -1 ? undefined : process.argv[index + 1];
  if (!out) {
    console.error("Usage: pnpm data:export --out roster-export.zip");
    return 2;
  }
  const manifest = await exportToFile(migrationDatabaseUrl(), out);
  for (const [name, { rows }] of Object.entries(manifest.files)) console.log(`${name.padEnd(28)} ${rows}`);
  console.log(`Wrote ${out} (schema ${manifest.schemaVersion.slice(0, 12)})`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "export failed");
      process.exit(1);
    });
}
