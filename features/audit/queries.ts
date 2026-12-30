import "server-only";
import { eq, sql, type SQL } from "drizzle-orm";
import type { NamedRow } from "@/components/app/choices";
import { personChoice } from "@/features/directory/choice";
import { staff, user } from "@/lib/db/schema";
import { db } from "@/lib/db/client";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { DomainError } from "@/lib/errors";
import { parseIsoDate, type IsoDate } from "@/lib/dates/iso";

export const AUDIT_PAGE_SIZE = 50;

export type AuditFilter = { actorId?: string; entityType?: string; action?: string; from?: IsoDate; to?: IsoDate };

export type AuditRow = {
  id: number;
  at: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

const SLUG = /^[\w.:-]{1,100}$/;

export function parseAuditFilter(get: (key: string) => string | undefined): AuditFilter {
  const filter: AuditFilter = {};
  const actor = get("actor");
  if (actor && SLUG.test(actor)) filter.actorId = actor;
  const entityType = get("entity");
  if (entityType && SLUG.test(entityType)) filter.entityType = entityType;
  const action = get("action");
  if (action && SLUG.test(action)) filter.action = action;
  const from = parseIsoDate(get("from"));
  if (from) filter.from = from;
  const to = parseIsoDate(get("to"));
  if (to) filter.to = to;
  return filter;
}

function requireAudit(viewer: Viewer): void {
  if (!policies.viewAudit.check(viewer)) throw new DomainError("FORBIDDEN", "Not allowed");
}

/** Newest first, 50 a page. `timezone` decides which day a row belongs to for the date range. */
export async function listAudit(viewer: Viewer, filter: AuditFilter, page: number, timezone: string): Promise<{ rows: AuditRow[]; total: number }> {
  requireAudit(viewer);
  const where: SQL[] = [];
  if (filter.actorId) where.push(sql`a.actor_id = ${filter.actorId}`);
  if (filter.entityType) where.push(sql`a.entity_type = ${filter.entityType}`);
  if (filter.action) where.push(sql`a.action = ${filter.action}`);
  if (filter.from) where.push(sql`(a.created_at AT TIME ZONE ${timezone})::date >= ${filter.from}::date`);
  if (filter.to) where.push(sql`(a.created_at AT TIME ZONE ${timezone})::date <= ${filter.to}::date`);
  const condition = where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``;
  const [rows, total] = await Promise.all([
    db().execute<{ id: string; at: string; actor_id: string | null; actor_name: string | null; action: string; entity_type: string; entity_id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }>(sql`
      SELECT a.id, a.created_at AS at, a.actor_id, u.name AS actor_name, a.action, a.entity_type, a.entity_id, a.before, a.after
      FROM audit_log a LEFT JOIN "user" u ON u.id = a.actor_id
      ${condition}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${AUDIT_PAGE_SIZE} OFFSET ${(page - 1) * AUDIT_PAGE_SIZE}
    `),
    db().execute<{ n: string }>(sql`SELECT count(*) AS n FROM audit_log a ${condition}`),
  ]);
  return {
    rows: rows.rows.map((row) => ({
      id: Number(row.id),
      at: new Date(row.at).toISOString(),
      actorId: row.actor_id,
      actorName: row.actor_name,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      before: row.before,
      after: row.after,
    })),
    total: Number(total.rows[0]?.n ?? 0),
  };
}

export type AuditOptions = { actors: NamedRow[]; entityTypes: string[]; actions: string[] };

/** What the filter drop-downs offer: people who acted, and the entity types and actions that exist. */
export async function loadAuditOptions(viewer: Viewer): Promise<AuditOptions> {
  requireAudit(viewer);
  const [actors, entityTypes, actions] = await Promise.all([
    db().select(personChoice).from(staff).innerJoin(user, eq(user.id, staff.userId)).where(sql`EXISTS (SELECT 1 FROM audit_log a WHERE a.actor_id = ${user.id})`).orderBy(user.name),
    db().execute<{ entity_type: string }>(sql`SELECT DISTINCT entity_type FROM audit_log ORDER BY entity_type`),
    db().execute<{ action: string }>(sql`SELECT DISTINCT action FROM audit_log ORDER BY action`),
  ]);
  return { actors, entityTypes: entityTypes.rows.map((row) => row.entity_type), actions: actions.rows.map((row) => row.action) };
}

/** Where an audit row's entity lives in the app, if it has a page HR can open. */
export function entityHref(entityType: string, entityId: string): string | null {
  if (entityType === "staff") return `/directory/${entityId}`;
  if (entityType === "leave_request") return `/leave/${entityId}`;
  if (entityType === "leave_entitlement" || entityType === "balance_adjustment") return null;
  return null;
}
