import { describe, expect, it } from "vitest";
import { policies } from "@/lib/authz/policies";
import type { Role } from "@/lib/auth/permissions";
import type { Relationship } from "@/lib/authz/relationship";
import type { Viewer } from "@/lib/authz/viewer";

const viewer = (role: Role): Viewer => ({ userId: "me", role, email: "me@roster.test", name: "Me" });
const roles: Role[] = ["employee", "manager", "hr_admin"];
const relations: Relationship[] = ["self", "direct_report", "unrelated"];

type Expected = Record<Role, boolean>;
const all = (employee: boolean, manager: boolean, hr: boolean): Expected => ({ employee, manager, hr_admin: hr });

describe("capabilities that depend only on role", () => {
  const rows: Array<[string, (v: Viewer) => boolean, Expected]> = [
    ["viewDirectory", (v) => policies.viewDirectory.check(v), all(true, true, true)],
    ["viewDeactivatedStaff", (v) => policies.viewDeactivatedStaff.check(v), all(false, false, true)],
    ["submitOwnLeave", (v) => policies.submitOwnLeave.check(v), all(true, true, true)],
    ["viewApprovals", (v) => policies.viewApprovals.check(v), all(false, true, true)],
    ["viewCalendar team", (v) => policies.viewCalendar.check(v, "team"), all(true, true, true)],
    ["viewCalendar company", (v) => policies.viewCalendar.check(v, "company"), all(false, false, true)],
    ["exportOwnHistory", (v) => policies.exportOwnHistory.check(v), all(true, true, true)],
    ["exportTeamReport", (v) => policies.exportTeamReport.check(v), all(false, true, true)],
    ["exportCompanyReports", (v) => policies.exportCompanyReports.check(v), all(false, false, true)],
    ["downloadReport requests", (v) => policies.downloadReport.check(v, "requests"), all(false, false, true)],
    ["downloadReport balances", (v) => policies.downloadReport.check(v, "balances"), all(false, false, true)],
    ["downloadReport team-requests", (v) => policies.downloadReport.check(v, "team-requests"), all(false, true, true)],
    ["downloadReport my-history", (v) => policies.downloadReport.check(v, "my-history"), all(true, true, true)],
    ["downloadReport unknown", (v) => policies.downloadReport.check(v, "everything"), all(false, false, false)],
    ["exportBusinessData", (v) => policies.exportBusinessData.check(v), all(false, false, true)],
    ["viewAdminArea", (v) => policies.viewAdminArea.check(v), all(false, false, true)],
    ["manageStaff", (v) => policies.manageStaff.check(v), all(false, false, true)],
    ["manageLeaveSettings", (v) => policies.manageLeaveSettings.check(v), all(false, false, true)],
    ["viewAudit", (v) => policies.viewAudit.check(v), all(false, false, true)],
    ["manageEmailDelivery", (v) => policies.manageEmailDelivery.check(v), all(false, false, true)],
  ];
  for (const [name, check, expected] of rows) {
    for (const role of roles) {
      it(`${name} as ${role} is ${expected[role]}`, () => expect(check(viewer(role))).toBe(expected[role]));
    }
  }
});

describe("capabilities that depend on the relationship", () => {
  const cases: Array<[string, (v: Viewer, r: Relationship) => boolean, Record<Relationship, Expected>]> = [
    [
      "viewLeave",
      (v, relation) => policies.viewLeave.check(v, { relation }),
      { self: all(true, true, true), direct_report: all(false, true, true), unrelated: all(false, false, true) },
    ],
    [
      "recordLeaveFor",
      (v, relation) => policies.recordLeaveFor.check(v, { relation }),
      { self: all(true, true, true), direct_report: all(false, false, true), unrelated: all(false, false, true) },
    ],
  ];
  for (const [name, check, table] of cases) {
    for (const relation of relations) {
      for (const role of roles) {
        it(`${name} as ${role} on ${relation} is ${table[relation][role]}`, () =>
          expect(check(viewer(role), relation)).toBe(table[relation][role]));
      }
    }
  }
});

describe("decide", () => {
  const request = (employeeId: string, approverKind: "manager" | "hr", approverId: string | null) => ({ employeeId, approverKind, approverId });
  it("never lets anyone decide their own request", () => {
    for (const role of roles) expect(policies.decide.check(viewer(role), request("me", "manager", "me"))).toBe(false);
  });
  it("lets a manager decide only for the reports they approve", () => {
    expect(policies.decide.check(viewer("manager"), request("ana", "manager", "me"))).toBe(true);
    expect(policies.decide.check(viewer("manager"), request("ana", "manager", "other"))).toBe(false);
    expect(policies.decide.check(viewer("manager"), request("ana", "hr", null))).toBe(false);
  });
  it("never lets an employee decide", () => {
    expect(policies.decide.check(viewer("employee"), request("ana", "manager", "me"))).toBe(false);
  });
  it("lets HR decide any request but their own", () => {
    expect(policies.decide.check(viewer("hr_admin"), request("ana", "hr", null))).toBe(true);
    expect(policies.decide.check(viewer("hr_admin"), request("ana", "manager", "other"))).toBe(true);
  });
});

describe("withdraw and cancel", () => {
  const own = (status: string, startDate = "2026-03-10") => ({ employeeId: "me", status, startDate });
  const theirs = (status: string, startDate = "2026-03-10") => ({ employeeId: "ana", status, startDate });
  it("withdraw is for your own pending request only", () => {
    for (const role of roles) {
      expect(policies.withdraw.check(viewer(role), own("pending"))).toBe(true);
      expect(policies.withdraw.check(viewer(role), own("approved"))).toBe(false);
      expect(policies.withdraw.check(viewer(role), theirs("pending"))).toBe(false);
    }
  });
  it("cancel: own approved leave before it starts; HR any approved leave", () => {
    for (const role of ["employee", "manager"] as Role[]) {
      expect(policies.cancel.check(viewer(role), { request: own("approved"), today: "2026-03-09" })).toBe(true);
      expect(policies.cancel.check(viewer(role), { request: own("approved"), today: "2026-03-10" })).toBe(false);
      expect(policies.cancel.check(viewer(role), { request: theirs("approved"), today: "2026-03-01" })).toBe(false);
    }
    expect(policies.cancel.check(viewer("hr_admin"), { request: theirs("approved", "2026-01-01"), today: "2026-03-01" })).toBe(true);
    expect(policies.cancel.check(viewer("hr_admin"), { request: theirs("pending"), today: "2026-03-01" })).toBe(false);
  });
});
