import { withTransaction } from "../lib/db/tx";
import { drainOutbox, enqueueEmail } from "../lib/email/outbox";
import { appLink } from "../lib/email/links";
import { addressDomain } from "../lib/email/sender";
import { emailTransport } from "../lib/env";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

const to = argument("to");
if (!to || !to.includes("@")) {
  console.error("Usage: pnpm email:test --to you@example.com");
  process.exit(2);
}

const id = await withTransaction((tx) =>
  enqueueEmail(tx, {
    kind: "test",
    to,
    payload: { link: appLink("/") },
    idempotencyKey: `test:${crypto.randomUUID()}`,
  }),
);
const result = await drainOutbox({ ids: id ? [id] : [], limit: 1 });
console.log(`transport=${emailTransport()} to=@${addressDomain(to)}`, result);
process.exit(result.sent === 1 ? 0 : 1);
