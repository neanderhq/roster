import "server-only";
import { createHash } from "node:crypto";
import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { getClock } from "@/lib/clock";
import { db } from "@/lib/db/client";
import { staff, staffPictures } from "@/lib/db/schema";
import { withTransaction } from "@/lib/db/tx";
import { DomainError } from "@/lib/errors";
import { cleanPicture } from "./picture";

export const savePictureSchema = z.object({
  personId: z.string().min(1).max(100),
  image: z.string().min(1).max(205_000, "Choose a smaller picture").regex(/^[A-Za-z0-9+/]+=*$/, "Choose a picture"),
});
export const removePictureSchema = z.object({ personId: z.string().min(1).max(100) });

function mayChange(actor: Viewer, personId: string) {
  if (!policies.changePicture.check(actor, { personId })) throw new DomainError("NOT_FOUND", "Not found");
}

/** Saves someone's picture over the one before it. The person themself or HR. */
export async function savePicture(actor: Viewer, input: { personId: string; image: string }): Promise<{ version: string }> {
  mayChange(actor, input.personId);
  const clean = cleanPicture(Buffer.from(input.image, "base64"));
  if (!clean) throw new DomainError("INVALID", "This picture cannot be used. Choose another one");
  const image = Buffer.from(clean);
  const version = createHash("sha256").update(image).digest("hex").slice(0, 16);
  return withTransaction(async (tx) => {
    const [person] = await tx.select({ id: staff.userId }).from(staff).where(eq(staff.userId, input.personId)).limit(1).for("update");
    if (!person) throw new DomainError("NOT_FOUND", "Not found");
    const [before] = await tx.select({ version: staffPictures.version }).from(staffPictures).where(eq(staffPictures.staffId, person.id)).limit(1);
    if (before?.version === version) return { version };
    const row = { image, version, updatedAt: getClock().now().toISOString() };
    await tx.insert(staffPictures).values({ staffId: person.id, ...row }).onConflictDoUpdate({ target: staffPictures.staffId, set: row });
    await writeAudit(tx, { actorId: actor.userId, action: "staff.picture_saved", entityType: "staff", entityId: person.id, before: before ? { picture: before.version } : undefined, after: { picture: version } });
    return { version };
  });
}

/** Goes back to initials. Repeating it changes nothing. */
export async function removePicture(actor: Viewer, personId: string): Promise<void> {
  mayChange(actor, personId);
  await withTransaction(async (tx) => {
    const [before] = await tx.delete(staffPictures).where(eq(staffPictures.staffId, personId)).returning({ version: staffPictures.version });
    if (before) await writeAudit(tx, { actorId: actor.userId, action: "staff.picture_removed", entityType: "staff", entityId: personId, before: { picture: before.version } });
  });
}

/** Like the rest of the record: people who have not joined or have left are for HR. */
const visibleTo = (viewer: Viewer) => (viewer.role === "hr_admin" ? undefined : or(eq(staff.status, "active"), eq(staff.userId, viewer.userId)));

/** Everyone with a picture this viewer may see, with its version. */
export async function loadPictures(viewer: Viewer): Promise<Record<string, string>> {
  const rows = await db().select({ id: staffPictures.staffId, version: staffPictures.version }).from(staffPictures).innerJoin(staff, eq(staff.userId, staffPictures.staffId)).where(visibleTo(viewer));
  return Object.fromEntries(rows.map((row) => [row.id, row.version]));
}

export async function loadPicture(viewer: Viewer, personId: string): Promise<{ image: Buffer; version: string } | null> {
  const [row] = await db()
    .select({ image: staffPictures.image, version: staffPictures.version })
    .from(staffPictures)
    .innerJoin(staff, eq(staff.userId, staffPictures.staffId))
    .where(and(eq(staffPictures.staffId, personId), visibleTo(viewer)))
    .limit(1);
  return row ?? null;
}
