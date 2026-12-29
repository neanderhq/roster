import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { departments, holidays, staff, user } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { DomainError } from "@/lib/errors";

export type Absence = {
  start: IsoDate;
  end: IsoDate;
  startsAtNoon: boolean;
  endsAtNoon: boolean;
  workingDays: number;
  /** Only for someone who may open the request itself. */
  requestId: string | null;
};

/**
 * What the calendar may show. There is no field for a note, a reason or the kind of leave anywhere
 * in this type, and the absences come from `v_team_absences`, which has none either.
 */
export type CalendarView = {
  days: IsoDate[];
  holidays: Array<{ date: IsoDate; name: string }>;
  /** People with leave in these days first, then everyone else, both by name. */
  people: Array<{ id: string; name: string; department: string | null; /** The weekdays they work. */ weekdays: string; absences: Absence[] }>;
  away: number;
};

/** Who the viewer may see: everyone for HR; otherwise themself, their manager, their peers and their reports. */
async function peopleInScope(viewer: Viewer, departmentId?: string): Promise<string[]> {
  if (viewer.role === "hr_admin") {
    const rows = await db()
      .select({ id: staff.userId })
      .from(staff)
      .where(and(eq(staff.status, "active"), departmentId ? eq(staff.departmentId, departmentId) : undefined));
    return rows.map((row) => row.id);
  }
  const [me] = await db().select({ managerId: staff.managerId }).from(staff).where(eq(staff.userId, viewer.userId)).limit(1);
  const related = [eq(staff.userId, viewer.userId)];
  if (me?.managerId) related.push(eq(staff.userId, me.managerId), eq(staff.managerId, me.managerId));
  if (viewer.role === "manager") related.push(eq(staff.managerId, viewer.userId));
  const rows = await db()
    .select({ id: staff.userId })
    .from(staff)
    .where(and(eq(staff.status, "active"), or(...related)));
  return rows.map((row) => row.id);
}

/** Lower case without accents, so "jose" finds "José". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Approved leave on the given days for the people the viewer may see. `departmentId` narrows
 * HR's view; for others it is ignored, because their scope is already their team.
 */
export async function timeline(viewer: Viewer, input: { days: IsoDate[]; departmentId?: string; q?: string; awayOnly?: boolean }): Promise<CalendarView> {
  if (!policies.viewCalendar.check(viewer, viewer.role === "hr_admin" ? "company" : "team")) throw new DomainError("FORBIDDEN", "Not allowed");
  const { days } = input;
  const first = days[0]!;
  const last = days.at(-1)!;
  const ids = await peopleInScope(viewer, viewer.role === "hr_admin" ? input.departmentId : undefined);
  const holidayRows = db()
    .select({ date: holidays.date, name: holidays.name })
    .from(holidays)
    .where(and(sql`${holidays.date} >= ${first}::date`, sql`${holidays.date} <= ${last}::date`))
    .orderBy(holidays.date);
  if (ids.length === 0) return { days, holidays: (await holidayRows) as CalendarView["holidays"], people: [], away: 0 };

  const scope = sql.join(ids.map((id) => sql`${id}`), sql`, `);
  const [people, absences, holidayList] = await Promise.all([
    db()
      .select({ id: user.id, name: user.name, department: departments.name, managerId: staff.managerId, weekdays: staff.workingWeekdays })
      .from(user)
      .innerJoin(staff, eq(staff.userId, user.id))
      .leftJoin(departments, eq(departments.id, staff.departmentId))
      .where(inArray(user.id, ids))
      .orderBy(user.name, user.id),
    db().execute(sql`
      SELECT a.employee_id, to_char(a.start_date, 'YYYY-MM-DD') AS start_date, to_char(a.end_date, 'YYYY-MM-DD') AS end_date, a.starts_at_noon, a.ends_at_noon, a.working_days, a.id AS request_id
      FROM v_team_absences a
      WHERE a.employee_id IN (${scope}) AND a.start_date <= ${last}::date AND a.end_date >= ${first}::date
      ORDER BY a.start_date, a.starts_at_noon
    `),
    holidayRows,
  ]);

  const managers = new Map(people.map((person) => [person.id, person.managerId]));
  const mayOpen = (personId: string) =>
    policies.viewLeave.check(viewer, { relation: personId === viewer.userId ? "self" : managers.get(personId) === viewer.userId ? "direct_report" : "unrelated" });
  const byPerson = new Map<string, Absence[]>();
  for (const row of absences.rows as Array<Record<string, unknown>>) {
    const personId = String(row.employee_id);
    const list = byPerson.get(personId) ?? [];
    list.push({
      start: String(row.start_date) as IsoDate,
      end: String(row.end_date) as IsoDate,
      startsAtNoon: row.starts_at_noon === true,
      endsAtNoon: row.ends_at_noon === true,
      workingDays: Number(row.working_days),
      requestId: mayOpen(personId) ? String(row.request_id) : null,
    });
    byPerson.set(personId, list);
  }
  const wanted = plain(input.q?.trim() ?? "");
  const rows = people
    .filter((person) => !wanted || plain(person.name).includes(wanted))
    .map((person) => ({ id: person.id, name: person.name, department: person.department, weekdays: person.weekdays, absences: byPerson.get(person.id) ?? [] }));
  const away = rows.filter((person) => person.absences.length > 0);
  return {
    days,
    holidays: holidayList as CalendarView["holidays"],
    people: input.awayOnly ? away : [...away, ...rows.filter((person) => person.absences.length === 0)],
    away: away.length,
  };
}
