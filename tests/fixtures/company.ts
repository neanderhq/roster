import { addDays, compare, weekday, type IsoDate } from "../../lib/dates/iso";
import { countWorkingDays } from "../../lib/dates/working-days";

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
  jobTitle: string;
  department: string;
  managerKey: string | null;
  status: PersonStatus;
  annualAllowance: number;
  openingBalance: number;
};

export type Holiday = { date: string; name: string };

/** One step of a request's history, applied through the real services with the app clock set to `at`. */
export type SeedStep = {
  at: string;
  action: "submit" | "record" | "approve" | "reject" | "withdraw" | "cancel" | "edit";
  /** Person key of whoever acts. */
  by: string;
  start?: string;
  end?: string;
  /** The leave note (submit, record, edit), the decision note (reject) or the reason (cancel). */
  note?: string;
};

export type SeedRequest = { slot: string; personKey: string; steps: SeedStep[] };

export type SeedAdjustment = { key: string; year: number; delta: number; reason: string; slot: string };

export type Company = {
  seed: number;
  settings: { companyName: string; timezone: string; defaultAnnualAllowance: number };
  departments: string[];
  holidays: Holiday[];
  people: Person[];
  /** The leave history the acceptance profile loads: about 600 requests over 2026 and 2027. */
  requests: SeedRequest[];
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

/** The first title is for whoever leads a team; the others go round among the team. */
const JOB_TITLES: Record<(typeof DEPARTMENTS)[number], readonly string[]> = {
  Engineering: ["Engineering Manager", "Software Engineer", "Senior Software Engineer", "Quality Engineer", "Product Designer"],
  Operations: ["Operations Manager", "Operations Coordinator", "Logistics Specialist", "Facilities Coordinator"],
  Sales: ["Sales Manager", "Account Executive", "Sales Development Representative", "Account Manager"],
  Finance: ["Finance Manager", "Accountant", "Financial Analyst", "Payroll Specialist"],
  People: ["People Manager", "Recruiter", "People Operations Specialist", "Learning Coordinator"],
  "Customer Support": ["Support Manager", "Support Specialist", "Senior Support Specialist", "Onboarding Specialist"],
};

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
      jobTitle: "",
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
      jobTitle: "",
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

  const given = new Map<string, number>();
  for (const person of people) {
    const [lead, ...team] = JOB_TITLES[person.department as (typeof DEPARTMENTS)[number]];
    const count = given.get(person.department) ?? 0;
    if (person.role === "hr_admin") person.jobTitle = person.managerKey ? "Head of People" : "Chief People Officer";
    else if (person.role === "manager") person.jobTitle = lead!;
    else {
      person.jobTitle = team[count % team.length]!;
      given.set(person.department, count + 1);
    }
  }

  const holidays = HOLIDAYS.map((h) => ({ ...h }));
  return {
    seed,
    settings: { companyName: "Roster Test Co", timezone: "Africa/Addis_Ababa", defaultAnnualAllowance: 20 },
    departments: [...DEPARTMENTS],
    holidays,
    people,
    requests: [...personaRequests(), ...planRequests(seed, people, holidays)],
  };
}


const ADJUSTMENT_REASONS = ["Carried over from a previous employer", "Time off in lieu", "Correction after payroll check", "Long service day"];

/**
 * Ben's -1 correction plus about 38 small adjustments on generated people, in 2027. They
 * never take a balance below zero. Shared by the seeder and the request planner, so the
 * requests never spend days an adjustment removed.
 */
export function planAdjustments(seed: number, people: readonly Person[]): SeedAdjustment[] {
  const adjustments: SeedAdjustment[] = [{ key: "ben", year: 2027, delta: -1, reason: "correction", slot: "ben-correction" }];
  const random = mulberry32(seed + 1);
  const generated = people.filter((person) => person.key.startsWith("u") && person.status === "active");
  for (let i = 0; i < 38; i += 1) {
    const person = generated[Math.floor(random() * generated.length)]!;
    const delta = [-2, -1, 1, 2][Math.floor(random() * 4)]!;
    const taken = adjustments.filter((a) => a.key === person.key && a.year === 2027).reduce((sum, a) => sum + a.delta, 0);
    if (person.annualAllowance + person.openingBalance + taken + delta < 0) continue;
    adjustments.push({ key: person.key, year: 2027, delta, reason: ADJUSTMENT_REASONS[Math.floor(random() * 4)]!, slot: `random-${i}` });
  }
  return adjustments;
}

/** The final "today" of the acceptance data. Nothing in the history happens after it. */
const HISTORY_END: IsoDate = "2027-01-28" as IsoDate;

const LEAVE_NOTES = ["Family event", "Medical appointment", "Travel", "Moving house", "Rest", "Wedding", "School holiday"];
const REJECTION_NOTES = ["Release week, please move it", "Too many people away", "Month-end close", "Please pick other dates"];
const CANCEL_REASONS = ["Entered by mistake", "Project deadline", "Employee asked for the change"];

/** The hand-written histories of the five personas (final state at 2027-02-01). */
function personaRequests(): SeedRequest[] {
  const step = (at: string, action: SeedStep["action"], by: string, extra: Partial<SeedStep> = {}): SeedStep => ({ at: `${at}T09:00:00.000Z`, action, by, ...extra });
  return [
    {
      slot: "persona-ana-1",
      personKey: "ana",
      steps: [step("2027-01-18", "submit", "ana", { start: "2027-03-01", end: "2027-03-05" }), step("2027-01-19", "approve", "mia")],
    },
    {
      slot: "persona-ben-1",
      personKey: "ben",
      steps: [step("2027-01-19", "submit", "ben", { start: "2027-04-12", end: "2027-04-14" }), step("2027-01-20", "approve", "mia")],
    },
    { slot: "persona-ben-2", personKey: "ben", steps: [step("2027-01-25", "submit", "ben", { start: "2027-06-07", end: "2027-06-11" })] },
    {
      slot: "persona-chen-1",
      personKey: "chen",
      steps: [
        step("2027-01-20", "submit", "chen", { start: "2027-05-14", end: "2027-05-17" }),
        step("2027-01-21", "approve", "hana"),
        step("2027-01-25", "edit", "chen", { start: "2027-05-13", end: "2027-05-17" }),
      ],
    },
    {
      slot: "persona-dana-1",
      personKey: "dana",
      steps: [
        step("2027-01-15", "submit", "dana", { start: "2027-07-05", end: "2027-07-09" }),
        step("2027-01-16", "approve", "mia"),
        step("2027-01-28", "cancel", "dana"),
      ],
    },
    {
      slot: "persona-dana-2",
      personKey: "dana",
      steps: [step("2027-01-26", "submit", "dana", { start: "2027-08-02", end: "2027-08-03" }), step("2027-01-27", "withdraw", "dana")],
    },
    {
      slot: "persona-eli-1",
      personKey: "eli",
      steps: [step("2027-01-22", "submit", "eli", { start: "2027-10-04", end: "2027-10-07" }), step("2027-01-23", "approve", "hana")],
    },
  ];
}

type Outcome = "approved" | "recorded" | "pending" | "rejected" | "withdrawn" | "cancelled";

/**
 * About 600 requests for the generated people (the personas have hand-written ones):
 * approved 60%, pending 12%, rejected 10%, withdrawn 10%, cancelled 8%, with 30 edited
 * and 25 recorded by HR. Every request takes a Monday-to-Thursday window of its own, so
 * none overlaps another, and each person's days stay inside their allowance after
 * adjustments. Uses its own PRNG stream, so the people above never change.
 */
function planRequests(seed: number, people: readonly Person[], holidays: readonly Holiday[]): SeedRequest[] {
  const random = mulberry32(seed + 2);
  const pickFrom = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const holidaySet = new Set(holidays.map((holiday) => holiday.date as IsoDate));
  const byKey = new Map(people.map((person) => [person.key, person]));
  const candidates = people.filter((person) => person.key.startsWith("u") && person.status === "active");
  const adjustments = planAdjustments(seed, people);

  const deciderOf = (person: Person): string => {
    const manager = person.managerKey ? byKey.get(person.managerKey) : undefined;
    return manager && manager.status === "active" ? manager.key : "hana";
  };

  const mondays = (year: number, from: IsoDate, to: IsoDate): IsoDate[] => {
    const found: IsoDate[] = [];
    for (let day = `${year}-01-01` as IsoDate; compare(day, `${year}-12-27` as IsoDate) <= 0; day = addDays(day, 1)) {
      if (weekday(day) === 1 && compare(day, from) >= 0 && compare(day, to) <= 0) found.push(day);
    }
    return found;
  };
  const windows = {
    y2026: mondays(2026, "2026-01-05" as IsoDate, "2026-12-27" as IsoDate),
    y2027Past: mondays(2027, "2027-01-04" as IsoDate, "2027-01-18" as IsoDate),
    y2027: mondays(2027, "2027-01-04" as IsoDate, "2027-12-27" as IsoDate),
    y2027Future: mondays(2027, "2027-03-01" as IsoDate, "2027-12-27" as IsoDate),
  };

  const usedWeeks = new Map<string, Set<string>>();
  const reserved = new Map<string, number>();
  const capacity = (person: Person, year: number) =>
    person.annualAllowance + person.openingBalance + adjustments.filter((a) => a.key === person.key && a.year === year).reduce((sum, a) => sum + a.delta, 0) - 1;

  const outcomes: Outcome[] = [
    ...Array<Outcome>(25).fill("recorded"),
    ...Array<Outcome>(332).fill("approved"),
    ...Array<Outcome>(70).fill("pending"),
    ...Array<Outcome>(60).fill("rejected"),
    ...Array<Outcome>(59).fill("withdrawn"),
    ...Array<Outcome>(47).fill("cancelled"),
  ];
  for (let i = outcomes.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [outcomes[i], outcomes[j]] = [outcomes[j]!, outcomes[i]!];
  }

  const instant = (date: string, hour = 9) => `${date}T${String(hour + Math.floor(random() * 6)).padStart(2, "0")}:${String(Math.floor(random() * 60)).padStart(2, "0")}:00.000Z`;
  const rangeOf = (monday: IsoDate, length: number) => ({ start: monday, end: addDays(monday, length - 1) });
  const daysIn = (start: IsoDate, end: IsoDate) => countWorkingDays(start, end, holidaySet).days;
  const wantNote = () => random() < 0.35;

  let edits = { approved: 22, pending: 8 };
  const requests: SeedRequest[] = [];

  for (const outcome of outcomes) {
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const person = pickFrom(candidates);
      const pool =
        outcome === "pending" ? windows.y2027Future : outcome === "recorded" ? [...windows.y2026, ...windows.y2027Past] : random() < 0.5 ? windows.y2026 : windows.y2027;
      const monday = pickFrom(pool);
      const year = Number(monday.slice(0, 4));
      const weeks = usedWeeks.get(`${person.key}:${year}`) ?? new Set<string>();
      if (weeks.has(monday)) continue;

      const length = 1 + Math.floor(random() * 4);
      const first = rangeOf(monday, length);
      const days = daysIn(first.start, first.end);
      if (days < 1) continue;

      // Some approved and pending requests are edited: the same Monday, a different length.
      const wantsEdit = (outcome === "approved" && edits.approved > 0) || (outcome === "pending" && edits.pending > 0);
      let second: { start: IsoDate; end: IsoDate } | null = null;
      if (wantsEdit) {
        const otherLength = ((length + Math.floor(random() * 3)) % 4) + 1;
        const candidate = rangeOf(monday, otherLength === length ? (length % 4) + 1 : otherLength);
        if (daysIn(candidate.start, candidate.end) >= 1) second = candidate;
        else continue;
      }
      const need = Math.max(days, second ? daysIn(second.start, second.end) : 0);
      const spent = reserved.get(`${person.key}:${year}`) ?? 0;
      if (spent + need > capacity(person, year)) continue;

      weeks.add(monday);
      usedWeeks.set(`${person.key}:${year}`, weeks);
      // Leave that is later rejected, withdrawn or cancelled holds its days only for a while,
      // but reserving them keeps the plan simple and safe.
      reserved.set(`${person.key}:${year}`, spent + need);

      const slot = `r${String(requests.length + 1).padStart(3, "0")}`;
      const decider = deciderOf(person);
      const at = (date: IsoDate, hour = 9) => instant(date, hour);
      const steps: SeedStep[] = [];

      if (outcome === "recorded") {
        const recorder = pickFrom(["hana", "hugo"]);
        steps.push({ at: at(addDays(first.end, 2)), action: "record", by: recorder, start: first.start, end: first.end, ...(wantNote() ? { note: pickFrom(LEAVE_NOTES) } : {}) });
      } else {
        const lead = 10 + Math.floor(random() * 30);
        const createdOn0 = outcome === "pending" ? addDays(HISTORY_END, -Math.floor(random() * 60)) : addDays(first.start, -lead);
        const createdOn = compare(createdOn0, HISTORY_END) > 0 ? addDays(HISTORY_END, -Math.floor(random() * 20)) : createdOn0;
        const step = (date: IsoDate, action: SeedStep["action"], by: string, extra: Partial<SeedStep> = {}): SeedStep => ({ at: at(date), action, by, ...extra });
        steps.push(step(createdOn, "submit", person.key, { start: first.start, end: first.end, ...(wantNote() ? { note: pickFrom(LEAVE_NOTES) } : {}) }));
        const day = (n: number) => addDays(createdOn, n);
        if (outcome === "approved") {
          steps.push(step(day(1), "approve", decider));
          if (second) {
            steps.push(step(day(2), "edit", person.key, { start: second.start, end: second.end }));
            steps.push(step(day(3), "approve", decider));
            edits = { ...edits, approved: edits.approved - 1 };
          }
        } else if (outcome === "pending") {
          if (second) {
            steps.push(step(day(1), "edit", person.key, { start: second.start, end: second.end }));
            edits = { ...edits, pending: edits.pending - 1 };
          }
        } else if (outcome === "rejected") {
          steps.push(step(day(1), "reject", decider, { note: pickFrom(REJECTION_NOTES) }));
        } else if (outcome === "withdrawn") {
          steps.push(step(day(1), "withdraw", person.key));
        } else {
          steps.push(step(day(1), "approve", decider));
          if (random() < 0.2) steps.push(step(addDays(first.start, -1), "cancel", "hana", { note: pickFrom(CANCEL_REASONS) }));
          else steps.push(step(day(3), "cancel", person.key));
        }
      }
      requests.push({ slot, personKey: person.key, steps });
      break;
    }
  }
  return requests;
}

/** Canonical JSON used by the committed snapshot; the hash test compares this exact text. */
export function serializeCompany(company: Company): string {
  return JSON.stringify(company, null, 2) + "\n";
}
