import { beforeAll } from "vitest";

beforeAll(() => {
  if (!process.env.TEST_DATABASE_URL && !process.env.MIGRATION_DATABASE_URL) {
    throw new Error(
      "TEST_DATABASE_URL is not configured. The db project needs a PostgreSQL owner connection.",
    );
  }
});
