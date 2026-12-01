import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { generateCompany } from "../company";
import { csv, importRows } from "./generate";

const company = generateCompany();
const rows = importRows(company);
const directory = "tests/fixtures/imports";
const write = (filename: string, content: string) => {
  const path = join(directory, filename);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};

write("clean-100.csv", csv(rows));

const updates = rows.slice(0, 12).map((row, index) => ({
  ...row,
  full_name: index % 2 === 0 ? `${row.full_name} Updated` : row.full_name,
  job_title: "Updated Title",
  annualAllowance: 25,
}));
const additions = rows.slice(-3).map((row, index) => ({
  ...row,
  email: `new.person${index + 1}@roster.test`,
  full_name: `New Person ${index + 1}`,
  manager_email: rows[0]!.email,
}));
write("update-12-3.csv", csv([...updates, ...rows.slice(12, -3), ...additions]));

write("errors.csv", csv([
  { ...rows[14]!, email: "not-an-email" },
  { ...rows[15]!, manager_email: "missing.manager@roster.test" },
  { ...rows[16]!, email: "duplicate.person@roster.test" },
  { ...rows[17]!, email: "duplicate.person@roster.test" },
  { ...rows[3]!, manager_email: rows[4]!.email },
  { ...rows[4]!, manager_email: rows[3]!.email },
]));
write("missing-email-column.csv", "full_name,job_title\nAna Silva,Analyst\n");
write(
  "semicolon-bom.csv",
  `\uFEFF${csv([
    { ...rows[0]!, email: "hana@roster.test" },
    { ...rows[1]!, email: "hugo@roster.test", manager_email: "hana@roster.test" },
  ]).replaceAll(",", ";")}`,
);
