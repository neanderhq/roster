import { describe, expect, it } from "vitest";

import type { ExistingStaff } from "../../features/imports/schema";
import { keepMissing, validateImportRows, type ImportRowInput } from "../../features/imports/validate";

const row = (rowNumber: number, values: Record<string, string>): ImportRowInput => ({ rowNumber, values });

const staff = (overrides: Partial<ExistingStaff> & Pick<ExistingStaff, "id" | "email" | "name">): ExistingStaff => ({
  jobTitle: null,
  departmentName: null,
  managerId: null,
  role: "employee",
  status: "active",
  ...overrides,
});

const manager = staff({ id: "u-manager", email: "manager@roster.test", name: "Mia Manager", role: "manager" });
const hana = staff({ id: "u-hana", email: "hana@roster.test", name: "Hana HR", role: "hr_admin" });
const people = [manager, hana, staff({ id: "u-self", email: "self@roster.test", name: "Sam Self" })];

describe("validateImportRows", () => {
  it("adds nobody to an archived department, but lets the people in it stay", () => {
    const inside = staff({ id: "u-old", email: "old@roster.test", name: "Olga Old", departmentName: "Old Office" });
    const rows = validateImportRows(
      [
        row(1, { email: inside.email, full_name: "New Name", department: "old office", role: inside.role }),
        row(2, { email: "new@roster.test", full_name: "New", department: "Old Office" }),
      ],
      [inside, ...people],
      new Set(["old office"]),
    );
    expect(rows[0]!.action).not.toBe("error");
    expect(rows[1]).toMatchObject({ action: "error", errors: [{ field: "department" }] });
  });

  it("marks both duplicate email rows as errors", () => {
    const rows = validateImportRows(
      [
        row(1, { email: "ana@roster.test", full_name: "Ana Silva" }),
        row(2, { email: "ANA@roster.test", full_name: "Ana Duplicate" }),
      ],
      [],
    );
    expect(rows.map((candidate) => candidate.action)).toEqual(["error", "error"]);
  });

  it("rejects an unknown manager", () => {
    const [result] = validateImportRows([row(1, { email: "ana@roster.test", full_name: "Ana", manager_email: "nope@roster.test" })], people);
    expect(result).toMatchObject({ action: "error", errors: [{ field: "manager_email" }] });
  });

  it("rejects a manager whose resolved role stays employee", () => {
    const [result] = validateImportRows([row(1, { email: "new@roster.test", full_name: "New", manager_email: "self@roster.test" })], people);
    expect(result).toMatchObject({ action: "error", errors: [{ field: "manager_email" }] });
  });

  it("detects loops across file rows", () => {
    const rows = validateImportRows(
      [
        row(1, { email: "a@roster.test", full_name: "A", manager_email: "b@roster.test", role: "manager" }),
        row(2, { email: "b@roster.test", full_name: "B", manager_email: "a@roster.test", role: "manager" }),
      ],
      [],
    );
    expect(rows.map((candidate) => candidate.action)).toEqual(["error", "error"]);
  });

  it("detects a loop through existing staff", () => {
    const existing = [
      staff({ id: "u-mia", email: "mia@roster.test", name: "Mia", role: "manager" }),
      staff({ id: "u-ana", email: "ana@roster.test", name: "Ana", managerId: "u-mia" }),
    ];
    const rows = validateImportRows([row(1, { email: "mia@roster.test", full_name: "Mia", manager_email: "ana@roster.test", role: "manager" })], existing);
    expect(rows[0]).toMatchObject({ action: "error", errors: [{ field: "manager_email" }] });
  });

  it("reads a role however it is typed and refuses one it does not know", () => {
    const rows = validateImportRows(
      [
        row(1, { email: "a@roster.test", full_name: "A", role: "HR admin" }),
        row(2, { email: "b@roster.test", full_name: "B", role: " Manager " }),
        row(3, { email: "c@roster.test", full_name: "C", role: "" }),
        row(4, { email: "d@roster.test", full_name: "D", role: "Manger" }),
      ],
      [hana],
    );
    expect(rows.slice(0, 3).map((item) => item.row?.role)).toEqual(["hr_admin", "manager", "employee"]);
    expect(rows[3]).toMatchObject({ action: "error", errors: [{ field: "role" }] });
  });

  it("refuses an allowance that is not a number instead of saving 0", () => {
    const rows = validateImportRows([row(1, { email: "a@roster.test", full_name: "A", annual_allowance: "twenty", opening_balance: "1.3" })], [hana]);
    expect(rows[0]).toMatchObject({ action: "error", errors: [{ field: "annual_allowance" }, { field: "opening_balance" }] });
  });

  it("shows a changed allowance as an update", () => {
    const existing = [hana, staff({ id: "u-ana", email: "ana@roster.test", name: "Ana", annualAllowance: 20, openingBalance: 0 })];
    const rows = validateImportRows([row(1, { email: "ana@roster.test", full_name: "Ana", annual_allowance: "25", opening_balance: "0" })], existing);
    expect(rows[0]).toMatchObject({ action: "update", diff: { annual_allowance: { from: 20, to: 25 } } });
  });

  it("changes nothing for columns that are not in the file", () => {
    const left = staff({ id: "u-left", email: "left@roster.test", name: "Left", role: "manager", status: "deactivated" });
    const existing = [hana, left, staff({ id: "u-mia", email: "mia@roster.test", name: "Mia", role: "manager", jobTitle: "Lead", departmentName: "Sales", managerId: "u-left" })];
    const file = keepMissing([row(1, { email: "MIA@roster.test", full_name: "Mia" })], existing);
    expect(validateImportRows(file, existing)[0]).toMatchObject({ action: "unchanged", row: { role: "manager", job_title: "Lead", department: "Sales", manager_email: "left@roster.test" } });
    // An empty cell in a column that is there still clears the value.
    const cleared = keepMissing([row(1, { email: "mia@roster.test", full_name: "Mia", job_title: "" })], existing);
    expect(validateImportRows(cleared, existing)[0]).toMatchObject({ action: "update", diff: { job_title: { from: "Lead", to: null } } });
  });

  it("keeps at least one active HR admin", () => {
    const rows = validateImportRows([row(1, { email: "hana@roster.test", full_name: "Hana Changed", role: "employee" })], [hana]);
    expect(rows[0]).toMatchObject({ action: "error", errors: [{ field: "role" }] });
  });

  it("classifies creates, unchanged rows and updates with field diffs", () => {
    const existing = [
      staff({ id: "u-ana", email: "ana@roster.test", name: "Ana Silva", jobTitle: "Engineer", departmentName: "Engineering", role: "employee", managerId: "u-manager" }),
    ];
    const rows = validateImportRows(
      [
        row(1, { email: "new@roster.test", full_name: "New Person" }),
        row(2, { email: "ana@roster.test", full_name: "Ana Silva", job_title: "Engineer", department: "Engineering", manager_email: "manager@roster.test", role: "employee" }),
      ],
      [manager, hana, ...existing],
    );
    expect(rows.map((candidate) => candidate.action)).toEqual(["create", "unchanged"]);

    const [update] = validateImportRows(
      [row(1, { email: "ana@roster.test", full_name: "Ana Updated", job_title: "Lead", department: "Product", role: "manager" })],
      [manager, hana, ...existing],
    );
    expect(update).toMatchObject({
      targetStaffId: "u-ana",
      diff: {
        full_name: { from: "Ana Silva", to: "Ana Updated" },
        job_title: { from: "Engineer", to: "Lead" },
        department: { from: "Engineering", to: "Product" },
        role: { from: "employee", to: "manager" },
      },
    });
  });
});
