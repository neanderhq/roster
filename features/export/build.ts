import { createHash } from "node:crypto";
import type { Archiver } from "archiver";
import type { ClientBase } from "pg";
import { CSV_BOM, csvLine } from "@/lib/csv";
import { getClock } from "@/lib/clock";
import packageJson from "@/package.json";
import {
  COMPANY_SETTINGS_FILE,
  COMPANY_SETTINGS_SQL,
  encodeCell,
  EXPORT_FILES,
  MANIFEST_FILE,
  SCHEMA_VERSION_SQL,
  type Manifest,
} from "./files";

// Not marked server-only: scripts/export-business-data.ts runs it outside Next.js.

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

export const appVersion = () => {
  const sha = process.env.GITHUB_SHA;
  return sha ? `${packageJson.version}+${sha.slice(0, 12)}` : packageJson.version;
};

/**
 * Writes every business file into `zip`, then `manifest.json` last, and finalizes it. All
 * files are read in one REPEATABLE READ, read-only transaction on `client`, so they show the
 * same moment. The caller owns the client (and releases it) and pipes the archive somewhere.
 */
export async function buildBusinessExport(zip: Archiver, { client, exportedBy }: { client: ClientBase; exportedBy: string }): Promise<Manifest> {
  const files: Manifest["files"] = {};
  const add = (name: string, data: Buffer, rows: number) => {
    files[name] = { rows, sha256: sha256(data) };
    zip.append(data, { name });
  };

  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  let schemaVersion: string;
  try {
    await client.query("SET LOCAL TimeZone = 'UTC'");
    schemaVersion = String((await client.query(SCHEMA_VERSION_SQL)).rows[0]?.hash ?? "none");
    const settings = (await client.query(COMPANY_SETTINGS_SQL)).rows[0] ?? {};
    add(COMPANY_SETTINGS_FILE, Buffer.from(`${JSON.stringify(settings, null, 2)}\n`), 1);
    for (const file of EXPORT_FILES) {
      // ponytail: one table in memory at a time; fine to tens of MB. Use a cursor and a
      // hashing pass-through stream if a company ever outgrows that.
      const result = await client.query(file.sql);
      const header = result.fields.map((field) => field.name);
      let text = CSV_BOM + csvLine(header);
      for (const row of result.rows) text += csvLine(header.map((column) => encodeCell(row[column])));
      add(file.name, Buffer.from(text), result.rows.length);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }

  const manifest: Manifest = {
    format: "roster-export",
    formatVersion: 1,
    schemaVersion,
    appVersion: appVersion(),
    generatedAt: getClock().now().toISOString(),
    exportedBy,
    files,
  };
  zip.append(`${JSON.stringify(manifest, null, 2)}\n`, { name: MANIFEST_FILE });
  await zip.finalize();
  return manifest;
}
