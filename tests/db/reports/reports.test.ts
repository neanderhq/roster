import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setTestClock } from "../../../lib/clock";
import { setEmailSender } from "../../../lib/email";
import { FakeSender } from "../../../lib/email/fake-sender";
import { parseCsv } from "../../../lib/csv";
import type { IsoDate } from "../../../lib/dates/iso";
import { recordLeaveForEmployee } from "../../../features/leave/service";
import { buildReport, EXPORT_LIMIT, recordExport } from "../../../features/reports/export";
import { parseRequestFilter, type RequestFilter } from "../../../features/reports/filter";
import { listBalances } from "../../../features/balances/queries";
import { listBalanceReport, listCompanyRequests, listMyRequests, listTeamRequests } from "../../../features/reports/queries";
import { csvStream } from "../../../lib/csv";
import { seedCompany, seedUserId } from "../../../scripts/seed-synthetic";
import { generateCompany } from "../../fixtures/company";
import { setupAuthDatabase, state, viewerFor } from "../auth/helpers";

setupAuthDatabase("roster_reports", { seed: false });

const TODAY = "2027-02-01" as IsoDate;
const hana = viewerFor("hana", "hr_admin", "Hana Tesfaye");
const mia = viewerFor("mia", "manager", "Mia Okafor");
const ana = viewerFor("ana", "employee", "Ana Silva");
const id = seedUserId;

beforeAll(async () => {
  setEmailSender(new FakeSender());
  await seedCompany(state.database.client, generateCompany(), "acceptance");
  setTestClock({ now: () => new Date("2027-02-01T09:00:00.000Z") });
}, 300_000);
afterAll(() => {
  setTestClock(null);
  setEmailSender(null);
});

async function csvOf(viewer: typeof hana, name: Parameters<typeof buildReport>[1], query = ""): Promise<string[][]> {
  const params = new URLSearchParams(query);
  const report = await buildReport(viewer, name, (key) => params.getAll(key), TODAY);
  const reader = csvStream(report.header, report.rows, report.footer).getReader();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  expect(text.startsWith("﻿")).toBe(true);
  return parseCsv(text);
}

const DAYS = 7;
const sumDays = (rows: string[][]) => rows.reduce((total, row) => total + Number(row[DAYS]), 0);

describe("company requests and the CSV agree", () => {
  async function departmentId(name: string): Promise<string> {
    const result = await state.database.client.query<{ id: string }>("SELECT id FROM departments WHERE name = $1", [name]);
    return result.rows[0]!.id;
  }

  it("matches for the whole company in 2027, Engineering pending, and Ana across two years", async () => {
    const engineering = await departmentId("Engineering");
    const cases: Array<[string, string]> = [
      ["company 2027", "year=2027"],
      ["Engineering pending", `status=pending&dept=${engineering}`],
      ["Ana 2026-2027", `person=${id("ana")}&from=2026-01-01&to=2027-12-31`],
    ];
    for (const [label, query] of cases) {
      const params = new URLSearchParams(query);
      const filter = parseRequestFilter((key) => params.getAll(key));
      const screen = await listCompanyRequests(hana, filter);
      const csv = await csvOf(hana, "requests", query);
      const [, ...rest] = csv;
      const total = rest.at(-1)!;
      const body = rest.slice(0, -1);
      expect(total[0], label).toBe("TOTAL");
      expect(body.length, label).toBe(screen.total);
      expect(Number(total[DAYS]), `${label}: TOTAL equals the sum of rows`).toBe(sumDays(body));
      expect(Number(total[DAYS]), `${label}: TOTAL equals the screen`).toBe(screen.totals.totalDays);
      // Walking the pages gives the same rows and the same days.
      let paged = 0;
      let pagedDays = 0;
      for (let page = 1; paged < screen.total; page += 1) {
        const { rows } = await listCompanyRequests(hana, filter, { page });
        if (rows.length === 0) break;
        paged += rows.length;
        pagedDays += rows.reduce((sum, row) => sum + row.workingDays, 0);
      }
      expect([paged, pagedDays], label).toEqual([screen.total, screen.totals.totalDays]);
    }
  });

  it("filters by status, year and overlapping dates", async () => {
    const pending = await listCompanyRequests(hana, { statuses: ["pending"] });
    expect(pending.rows.every((row) => row.status === "pending")).toBe(true);
    expect(pending.totals.days.approved).toBe(0);
    const june = await listCompanyRequests(hana, { personIds: [id("ben")], from: "2027-06-10" as IsoDate, to: "2027-06-20" as IsoDate });
    expect(june.rows.map((row) => row.startDate)).toEqual(["2027-06-07"]);
    const none = await listCompanyRequests(hana, { personIds: [id("ben")], from: "2027-06-12" as IsoDate, to: "2027-06-20" as IsoDate });
    expect(none.total).toBe(0);
  });

  it("shows leave HR records for Ana as approved and recorded by Hana", async () => {
    await recordLeaveForEmployee(hana, { employeeId: id("ana"), startDate: "2027-01-11", endDate: "2027-01-12", note: null });
    const { rows } = await listCompanyRequests(hana, { personIds: [id("ana")], from: "2027-01-01" as IsoDate, to: "2027-01-31" as IsoDate });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "approved", decidedBy: "Recorded by Hana Tesfaye", workingDays: 2 });
  });

  it("refuses everyone but HR", async () => {
    for (const viewer of [mia, ana]) {
      await expect(listCompanyRequests(viewer, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(buildReport(viewer, "balances", () => [], TODAY)).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
});

describe("balances report", () => {
  it("has a TOTAL equal to its rows and to v_balance_summary", async () => {
    const csv = await csvOf(hana, "balances", "year=2027");
    const [, ...rest] = csv;
    const total = rest.at(-1)!;
    const body = rest.slice(0, -1);
    const column = (name: string) => csv[0]!.indexOf(name);
    const view = await state.database.client.query<{ allowance: string; opening: string; adjustments: string; used: string; pending: string; available: string; n: string }>(
      "SELECT sum(allowance) allowance, sum(opening) opening, sum(adjustments) adjustments, sum(used) used, sum(pending) pending, sum(available) available, count(*) n FROM v_balance_summary WHERE year = 2027",
    );
    const v = view.rows[0]!;
    expect(body).toHaveLength(Number(v.n));
    for (const [name, expected] of [["Allowance", v.allowance], ["Opening balance", v.opening], ["Adjustments", v.adjustments], ["Pending", v.pending], ["Available", v.available]] as const) {
      expect(Number(total[column(name)]), name).toBe(Number(expected));
      expect(body.reduce((sum, row) => sum + Number(row[column(name)]), 0), `${name} rows`).toBe(Number(expected));
    }
    expect(Number(total[column("Taken")]) + Number(total[column("Upcoming")])).toBe(Number(v.used));
    const rows = await listBalanceReport(hana, 2027, TODAY);
    expect(rows.reduce((sum, row) => sum + row.available, 0)).toBe(Number(v.available));
  });
});

describe("people without an allowance of their own", () => {
  it("are in the balances report with the company default, as on the Balances page", async () => {
    const page = await listBalances(hana, { year: 2031, page: 1 });
    const report = await listBalanceReport(hana, 2031, TODAY);
    expect(report).toHaveLength(page.total);
    expect(new Set(report.map((row) => row.available))).toEqual(new Set([20]));
  });
});

describe("team and personal reports", () => {
  it("gives Mia only her reports and Ana only herself", async () => {
    const team = await listTeamRequests(mia);
    expect(new Set(team.rows.map((row) => row.employeeName))).toEqual(new Set(["Ana Silva", "Ben Carter", "Dana Haile"]));
    const csv = await csvOf(mia, "team-requests");
    expect(Number(csv.at(-1)![DAYS])).toBe(team.totals.totalDays);

    const mine = await listMyRequests(ana);
    expect(new Set(mine.rows.map((row) => row.employeeName))).toEqual(new Set(["Ana Silva"]));
    await expect(listTeamRequests(ana)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("writes spreadsheet formulas as text", async () => {
    await state.database.client.query(`UPDATE "user" SET name = '=HYPERLINK("x")' WHERE id = $1`, [id("dana")]);
    const csv = await csvOf(hana, "requests", `person=${id("dana")}`);
    expect(csv[1]![0]).toBe(`'=HYPERLINK("x")`);
    await state.database.client.query(`UPDATE "user" SET name = 'Dana Haile' WHERE id = $1`, [id("dana")]);
  });
});

describe("recording downloads", () => {
  it("audits the report and its parameters and stops at the limit", async () => {
    const filter: RequestFilter = { year: 2027 };
    for (let i = 0; i < EXPORT_LIMIT; i += 1) expect(await recordExport(mia, "team-requests", { filter })).toBe(true);
    expect(await recordExport(mia, "team-requests", { filter })).toBe(false);
    // The limit is per person.
    expect(await recordExport(hana, "requests", { year: 2027 })).toBe(true);
    const audit = await state.database.client.query<{ after: Record<string, unknown>; actor_id: string }>(
      "SELECT after, actor_id FROM audit_log WHERE action = 'export.downloaded' AND actor_id = $1 ORDER BY id DESC LIMIT 1",
      [hana.userId],
    );
    expect(audit.rows[0]!.after).toEqual({ report: "requests", year: 2027 });
    const count = await state.database.client.query<{ n: string }>("SELECT count(*) n FROM audit_log WHERE action = 'export.downloaded' AND actor_id = $1", [mia.userId]);
    expect(Number(count.rows[0]!.n)).toBe(EXPORT_LIMIT);
  });
});

describe("exports for chosen people", () => {
  it("holds only the people named, and nobody when the names cannot be read", async () => {
    const people = (csv: string[][]) => csv.slice(1, -1).map((row) => row[0]);
    expect(people(await csvOf(hana, "balances", `year=2027&person=${id("ben")},${id("ana")}`))).toEqual(["Ana Silva", "Ben Carter"]);
    expect(people(await csvOf(hana, "balances", "year=2027&person=%27%3B--"))).toEqual([]);
    expect(people(await csvOf(hana, "balances", "year=2027&person=unknown"))).toEqual([]);
    expect(people(await csvOf(hana, "balances", "year=2027")).length).toBeGreaterThan(50);
    expect(new Set(people(await csvOf(hana, "requests", `person=${id("ben")},${id("ana")}`)))).toEqual(new Set(["Ana Silva", "Ben Carter"]));
    await expect(buildReport(ana, "balances", () => [id("ana")], TODAY)).rejects.toThrow();
  });
});
