import { describe, expect, it } from "vitest";
import { above, buildOrg, findPeople, type OrgPerson } from "@/features/directory/org";

const person = (id: string, managerId: string | null, title: string | null = null): OrgPerson => ({ id, name: id, title, department: null, departmentId: null, managerId });

describe("the org tree", () => {
  it("nests people under their managers and keeps several tops", () => {
    const org = buildOrg([person("a", null), person("b", "a"), person("c", "b"), person("x", null), person("y", "x"), person("solo", null)]);
    expect(org.tops).toEqual(["a", "x"]);
    expect(org.alone).toEqual(["solo"]);
    expect(org.reports.get("a")).toEqual(["b"]);
    expect(above(org, "c")).toEqual(["b", "a"]);
  });

  it("starts a tree for people whose manager is not listed", () => {
    const org = buildOrg([person("a", "gone"), person("b", "a"), person("c", "gone")]);
    expect(org.tops).toEqual(["a"]);
    expect(org.alone).toEqual(["c"]);
  });

  it("cuts a loop once and still shows everyone", () => {
    const people = [person("a", "c"), person("b", "a"), person("c", "b"), person("d", "a"), person("self", "self")];
    const org = buildOrg(people);
    const shown = new Set([...org.tops, ...org.alone]);
    const walk = (id: string) => (org.reports.get(id) ?? []).forEach((next) => (expect(shown.has(next)).toBe(false), shown.add(next), walk(next)));
    org.tops.forEach(walk);
    expect(shown.size).toBe(people.length);
    for (const { id } of people) expect(above(org, id).length).toBeLessThan(people.length);
  });

  it("builds a long chain and a thousand people quickly", () => {
    const chain = Array.from({ length: 1000 }, (_, index) => person(String(index), index ? String(index - 1) : null));
    expect(above(buildOrg(chain), "999")).toHaveLength(999);
  });

  it("finds names without accents, and titles", () => {
    const people = [{ ...person("1", null, "Accountant"), name: "José Núñez" }, { ...person("2", null), name: "Ana" }];
    expect(findPeople(people, "jose")).toEqual(["1"]);
    expect(findPeople(people, "ACCOUNT")).toEqual(["1"]);
    expect(findPeople(people, " ")).toEqual([]);
  });
});
