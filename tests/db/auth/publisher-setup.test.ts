import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/publisher-setup/route";
import { verifyPublisher } from "@/lib/auth/publisher";
import { APP_URL, freshIp, SEED_PASSWORD, setupAuthDatabase, state } from "./helpers";

vi.mock(import("@/lib/auth/publisher"), async (importOriginal) => ({
  ...await importOriginal(),
  verifyPublisher: vi.fn(),
}));

setupAuthDatabase("roster_publisher_setup", { seed: false });

const email = "publisher@roster.test";

function claim(code: string) {
  return POST(new Request(`${APP_URL}/api/publisher-setup`, {
    method: "POST",
    headers: { origin: APP_URL, "content-type": "application/json", "x-forwarded-for": freshIp() },
    body: JSON.stringify({ name: "Publisher", email, password: SEED_PASSWORD, code }),
  }));
}

it("leaves the bootstrap lock and transaction free during verification and commits only one verified claim", async () => {
  const firstVerifying = Promise.withResolvers<void>();
  const secondVerifying = Promise.withResolvers<void>();
  const verified = Promise.withResolvers<void>();
  vi.mocked(verifyPublisher)
    .mockImplementationOnce(() => {
      firstVerifying.resolve();
      return verified.promise;
    })
    .mockImplementationOnce(() => {
      secondVerifying.resolve();
      return verified.promise;
    });

  const { client } = state.database;
  const first = claim("first-fixture");
  const claims = [first];
  try {
    expect(await Promise.race([firstVerifying.promise, first])).toBeUndefined();
    const { rows } = await client.query(`
      SELECT pg_try_advisory_xact_lock(727002) AS lock_available,
        NOT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()
            AND backend_type = 'client backend' AND xact_start IS NOT NULL
        ) AS no_open_transaction
    `);
    expect(rows).toEqual([{ lock_available: true, no_open_transaction: true }]);

    const second = claim("second-fixture");
    claims.push(second);
    expect(await Promise.race([secondVerifying.promise, second])).toBeUndefined();
  } finally {
    verified.resolve();
    await Promise.allSettled(claims);
  }

  const responses = await Promise.all(claims);
  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect((await client.query(`SELECT email FROM "user" WHERE role = 'hr_admin'`)).rows).toEqual([{ email }]);
  expect((await client.query("SELECT id FROM template_initialization")).rows).toEqual([{ id: "roster-publisher" }]);
});
