import { type Company, type Person } from "../company";

const HEADERS = ["email", "full_name", "job_title", "department", "manager_email", "role", "annual_allowance", "opening_balance"];

export type ImportCsvPerson = Person & { full_name: string; job_title: string | null; manager_email: string };

export function importRows(company: Company): ImportCsvPerson[] {
  return company.people.map((person) => {
    const manager = person.managerKey ? company.people.find((candidate) => candidate.key === person.managerKey) : undefined;
    return Object.assign({}, person, {
      full_name: person.name,
      job_title: person.jobTitle || null,
      email: person.email.replace("@roster.test", "@roster.import.test"),
      manager_email: manager ? manager.email.replace("@roster.test", "@roster.import.test") : "",
      status: "active",
    });
  });
}

export type CsvRow = Partial<Person> & { full_name: string; job_title?: string; department?: string; manager_email?: string };

export function csv(rows: Array<{ email: string } & Partial<Person>>): string {
  const cell = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  return `${HEADERS.join(",")}\n${rows
    .map((person) => {
      const row = person as CsvRow;
      return [
        person.email,
        row.full_name,
        row.job_title ?? "",
        row.department ?? "",
        row.manager_email ?? "",
        person.role ?? "employee",
        person.annualAllowance ?? 20,
        person.openingBalance ?? 0,
      ]
        .map(cell)
        .join(",");
    })
    .join("\n")}\n`;
}
