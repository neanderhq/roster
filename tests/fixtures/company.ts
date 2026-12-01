/**
 * Deterministic synthetic company: 100 people, 6 departments, a 3-level hierarchy.
 * Pure data, no I/O. Uses a seeded PRNG only: no Math.random, no Date.now, so the same
 * seed always gives byte-identical output. All emails use the reserved `.test` TLD.
 */
export type Role = "employee" | "manager" | "hr_admin";
export type PersonStatus = "active" | "deactivated";

export type Person = {
  key: string;
  name: string;
  email: string;
  role: Role;
  department: string;
  managerKey: string | null;
  status: PersonStatus;
  annualAllowance: number;
  openingBalance: number;
};

export type Holiday = { date: string; name: string };

export type Company = {
  seed: number;
  settings: { companyName: string; timezone: string; defaultAnnualAllowance: number };
  departments: string[];
  holidays: Holiday[];
  people: Person[];
};

export const DEFAULT_SEED = 20270201;

export const DEPARTMENTS = [
  "Engineering",
  "Operations",
  "Sales",
  "Finance",
  "People",
  "Customer Support",
] as const;

const HOLIDAYS: Holiday[] = [
  { date: "2026-01-07", name: "Winter Day" },
  { date: "2026-03-02", name: "Founders Day" },
  { date: "2026-05-01", name: "Labour Day" },
  { date: "2026-05-05", name: "Spring Day" },
  { date: "2026-09-28", name: "Harvest Day" },
  { date: "2027-01-07", name: "Winter Day" },
  { date: "2027-03-02", name: "Founders Day" },
  { date: "2027-04-30", name: "Labour Day" },
  { date: "2027-05-05", name: "Spring Day" },
  { date: "2027-09-27", name: "Harvest Day" },
];

const FIRST_NAMES = [
  "Abel", "Amara", "Bruno", "Chloe", "Dario", "Elena", "Farid", "Greta", "Hiro", "Ines",
  "Jonas", "Kofi", "Lena", "Mateo", "Nadia", "Olga", "Pavel", "Quinn", "Rosa", "Sami",
  "Tara", "Uma", "Viktor", "Wanjiru", "Xavier", "Yara", "Zane", "Alma", "Bekele", "Cora",
  "Dawit", "Esther", "Felix", "Gia", "Henok", "Isla", "Jabari", "Kira", "Leo", "Mina",
];

const LAST_NAMES = [
  "Adler", "Bianchi", "Castillo", "Demissie", "Eriksen", "Fofana", "Garcia", "Hoang",
  "Ivanov", "Jensen", "Kamau", "Lopez", "Mekonnen", "Novak", "Okoye", "Petrov",
  "Quintero", "Rossi", "Sato", "Tadesse", "Ueda", "Vargas", "Weber", "Xu",
  "Yilma", "Zielinski", "Abate", "Brandt", "Chaudhry", "Dube", "Eze", "Fischer",
  "Gebre", "Haddad", "Ito", "Jovanovic", "Khan", "Lindqvist", "Moreau", "Nwosu",
];

/** mulberry32: a small, fast, well-distributed 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

type Seedling = { first: string; last: string };

export function generateCompany(seed: number = DEFAULT_SEED): Company {
  const random = mulberry32(seed);
  const people: Person[] = [];

  const add = (person: Person) => {
    people.push(person);
    return person;
  };
  const persona = (
    first: string,
    last: string,
    role: Role,
    department: string,
    managerKey: string | null,
    extra: Partial<Person> = {},
  ): Person =>
    add({
      key: first.toLowerCase(),
      name: `${first} ${last}`,
      email: `${first.toLowerCase()}@roster.test`,
      role,
      department,
      managerKey,
      status: "active",
      annualAllowance: 20,
      openingBalance: 0,
      ...extra,
    });

  // Unique generated names, in a seeded order. Emails are first.last@roster.test.
  const pairs: Seedling[] = [];
  for (const first of FIRST_NAMES) for (const last of LAST_NAMES) pairs.push({ first, last });
  const names = shuffle(pairs, random);
  let nameIndex = 0;
  let personCount = 0;
  const generated = (role: Role, department: string, managerKey: string | null): Person => {
    const { first, last } = names[nameIndex++];
    personCount += 1;
    return add({
      key: `u${String(personCount).padStart(3, "0")}`,
      name: `${first} ${last}`,
      email: `${first.toLowerCase()}.${last.toLowerCase()}@roster.test`,
      role,
      department,
      managerKey,
      status: "active",
      annualAllowance: 20,
      openingBalance: 0,
    });
  };

  // Level 1: HR admins.
  persona("Hana", "Tesfaye", "hr_admin", "People", null);
  persona("Hugo", "Lindgren", "hr_admin", "People", "hana");

  // Level 2: 12 managers. Four personas, eight generated; each reports to Hana or Hugo.
  const hrKeys = ["hana", "hugo"];
  const managerKeys: string[] = [];
  const addManager = (build: (department: string, managerKey: string) => Person) => {
    const index = managerKeys.length;
    const manager = build(DEPARTMENTS[index % DEPARTMENTS.length], hrKeys[index % 2]);
    managerKeys.push(manager.key);
    return manager;
  };
  addManager((d, m) => persona("Mia", "Okafor", "manager", d, m));
  addManager((d, m) => persona("Chen", "Wei", "manager", d, m));
  addManager((d, m) => persona("Oscar", "Larsen", "manager", d, m));
  addManager((d, m) => persona("Max", "Rivera", "manager", d, m, { status: "deactivated" }));
  while (managerKeys.length < 12) addManager((d, m) => generated("manager", d, m));

  const departmentOf = (key: string) => people.find((p) => p.key === key)!.department;

  // Level 3: 86 employees.
  // Mia's team is exactly Ana, Ben and Dana (the leave personas used by later phases).
  persona("Ana", "Silva", "employee", departmentOf("mia"), "mia", { openingBalance: 2 });
  persona("Ben", "Carter", "employee", departmentOf("mia"), "mia");
  persona("Dana", "Haile", "employee", departmentOf("mia"), "mia");
  // Max is deactivated; his six reports have no active manager (the fallback path).
  persona("Eli", "Cohen", "employee", departmentOf("max"), "max");
  for (let i = 0; i < 5; i += 1) generated("employee", departmentOf("max"), "max");
  // Omar is on another team (Oscar's).
  persona("Omar", "Farouk", "employee", departmentOf("oscar"), "oscar");
  // The remaining 76 spread round-robin over the ten other managers.
  const others = managerKeys.filter((key) => key !== "mia" && key !== "max");
  for (let i = 0; i < 76; i += 1) {
    const managerKey = others[i % others.length];
    generated("employee", departmentOf(managerKey), managerKey);
  }

  // One deactivated employee: a generated one reporting to an active manager.
  const deactivatedEmployee = people.find(
    (p) => p.role === "employee" && p.key.startsWith("u") && p.managerKey !== "max",
  )!;
  deactivatedEmployee.status = "deactivated";

  // Allowances: five people at 25 days and three at 15, chosen from the generated staff.
  const pool = shuffle(
    people.filter((p) => p.key.startsWith("u") && p.status === "active"),
    random,
  );
  pool.slice(0, 5).forEach((p) => (p.annualAllowance = 25));
  pool.slice(5, 8).forEach((p) => (p.annualAllowance = 15));
  // Opening balances: whole days from -2 to +5 for generated people.
  for (const p of people) {
    if (p.key.startsWith("u")) p.openingBalance = Math.floor(random() * 8) - 2;
  }

  return {
    seed,
    settings: { companyName: "Roster Test Co", timezone: "Africa/Addis_Ababa", defaultAnnualAllowance: 20 },
    departments: [...DEPARTMENTS],
    holidays: HOLIDAYS.map((h) => ({ ...h })),
    people,
  };
}

/** Canonical JSON used by the committed snapshot; the hash test compares this exact text. */
export function serializeCompany(company: Company): string {
  return JSON.stringify(company, null, 2) + "\n";
}
