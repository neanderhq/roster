import { writeFileSync } from "node:fs";
import { generateCompany, serializeCompany } from "../tests/fixtures/company";

const path = "tests/fixtures/company.snapshot.json";
writeFileSync(path, serializeCompany(generateCompany()));
console.log(`wrote ${path}`);
