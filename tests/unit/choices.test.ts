import { describe, expect, it } from "vitest";
import { choices, findChoices, searchable } from "@/components/app/choices";
import { formatAhead } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";

const people = choices("None", [
  { id: "1", name: "José Núñez", email: "jose@roster.test", detail: "Finance" },
  { id: "2", name: "Søren Weiß", email: "sw@roster.test", detail: null },
  { id: "3", name: "Mia Okafor", email: "mia@roster.test", detail: "Engineering" },
]);
const found = (term: string) => findChoices(people.slice(1), term).map((option) => option.value);

describe("choices with a search", () => {
  it("finds people by name and email, without accents and in any order", () => {
    expect(found("jose")).toEqual(["1"]);
    expect(found("nunez jos")).toEqual(["1"]);
    expect(found("soren weiss")).toEqual(["2"]);
    expect(found("SW@")).toEqual(["2"]);
    expect(found("  ")).toEqual(["1", "2", "3"]);
    expect(found("nobody")).toEqual([]);
  });

  it("opens with a search for people and for long lists only", () => {
    expect(searchable(people)).toBe(true);
    expect(searchable(choices("All", [{ id: "a", name: "A" }]))).toBe(false);
    expect(searchable(choices("All", Array.from({ length: 12 }, (_, index) => ({ id: String(index), name: `Team ${index}` }))))).toBe(true);
  });
});

it("says how far a day is", () => {
  const ahead = (date: string) => formatAhead("2026-12-30" as IsoDate, date as IsoDate);
  expect(ahead("2026-12-30")).toBe("today");
  expect(ahead("2026-12-31")).toBe("tomorrow");
  expect(ahead("2027-01-01")).toBe("in 2 days");
  expect(ahead("2027-01-13")).toBe("in 2 weeks");
  expect(ahead("2027-04-12")).toBe("in 15 weeks");
});
