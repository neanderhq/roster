# Verification coverage

| Check | What it establishes |
| --- | --- |
| TypeScript and ESLint | Framework code/type/style checks |
| Health unit test | Public JSON health contract without credentials |
| Repository operator tests | Private creation payload; required checks/reviews; publication rejection for changed SHA, absent acceptance or a newer failed CI attempt |
| Production image test | Real Docker build, non-root entrypoint literal values, HTTP health/404/static assets, rendered shell, container restart and390px overflow smoke |
| UI gallery E2E (`pnpm test:e2e`) | Against the built image: `/dev/ui` has zero axe violations, no horizontal overflow at 390 px, every control reachable by Tab with a visible focus ring; `/dev/ui` returns 404 without `ENABLE_DEV_UI` |
| Synthetic company tests | The generator is byte-identical to the committed snapshot and has the exact counts, a loop-free hierarchy and the personas; seeding twice leaves identical rows; the clock honours test and E2E overrides and refuses a frozen clock for non-local origins |
| Auth tests (`pnpm test:db`, `tests/db/auth`) | Sign-in succeeds and fails with one generic error; the 6th attempt in a minute gets 429; public sign-up is refused; an expired, signed-out, banned or deactivated session gives no viewer; an invitation is single-use, expires after 7 days, can be revoked and is throttled after 10 attempts in 15 minutes; an invited person cannot sign in before accepting; bootstrap refuses when an HR admin exists and prints one link without email; a reset invalidates every earlier session, tokens are single-use and expire after an hour, unknown and deactivated addresses look identical and send nothing, the 4th request in an hour gets 429; changing a password keeps only the current session |
| Auth E2E (`pnpm test:e2e`) | Against the image with a throwaway PostgreSQL: sign in as a seeded person, session survives a reload, sign-out, `/` redirects without a cookie, security headers and CSP nonce, forgot password through reset to a new sign-in |
| Authorization tests (`pnpm test`, `tests/unit/authz-*.test.ts`) | A generated table of capability × role × relationship checks every policy; every exported Server Action and route handler under `features/**/actions.ts`, `app/**/actions.ts` and `app/**/route.ts` carries a policy tag unless it is on the short, justified allow-list (a temporary fixture inside the test proves an unwrapped export fails); the wrappers return `NOT_FOUND`, field errors, `MAINTENANCE` and mapped domain errors |
| Import tests (`pnpm test`, `tests/unit/imports-*.test.ts`) | CSV parsing accepts comma and semicolon files, strips a BOM, refuses files over 1 MB or with the wrong type, normalises headers, and rejects missing required or unknown columns; validation classifies creates, updates and unchanged rows and reports bad emails, duplicate emails, unknown managers, manager loops and the last-HR-admin case by row number |
| Directory tests (`pnpm test:db`, `tests/db/directory.test.ts`) | Search matches names, emails, titles and departments; filters and pagination work; deactivated people are visible only to HR; profile visibility follows the self, manager and HR rules; the leave panel is private until the leave phase supplies it; page performance stays within its budget |
| Import database tests (`pnpm test:db`, `tests/db/imports.test.ts`) | The clean 100-row fixture previews 100 creates and applies 100 invited staff; the update fixture previews 12 updates, 3 creates and 85 unchanged rows while preserving existing ids and writing per-person audits; the error fixture reports each error on the right row and prevents a direct apply; ownership, loop and last-HR-admin guards, invitation sending, re-apply refusal and 30-day cleanup are covered |
| Staff tests (`pnpm test:db`, `tests/db/staff`) | A stale save returns `STALE` with the current values and loses nothing; two- and three-person manager loops, a non-manager as manager, demoting the last HR admin and demoting a manager with reports are refused by database triggers; an email change revokes the invite, issues a new one, clears reset links and sessions and signs in with the new address; audit rows hold only changed fields; departments refuse duplicates and deletion while in use; deactivation needs every direct report reassigned, ends sessions at once, blocks sign-in and reset, and reactivation restores sign-in or issues an invite |
| App shell and staff E2E (`pnpm test:e2e`) | Seeded `acceptance` profile: each persona sees exactly its navigation items, a skip link and keyboard path work, axe finds no violations and nothing overflows at 390 px on the dashboard, staff list and departments; HR edits Ana's title and manager and sees it in the list; employees and managers get the not-found page for admin pages; HR deactivates Omar while he is signed in elsewhere and his next page load lands on sign-in |

### Phase 5 fixtures and browser checks

The import fixtures live in `tests/fixtures/imports/`. `tests/fixtures/imports/generate.ts`
derives them from the deterministic synthetic-company generator, so they contain no random
data or generated timestamps. The files cover a clean 100-person import, an update copy
with 12 changes and 3 new people, the expected error cases, a missing email column and a
semicolon-delimited file with a BOM.

Run the unit and policy tests with:

```sh
pnpm test
```

Run the database tests against a throwaway PostgreSQL, never the project database:

```sh
TEST_DATABASE_URL='postgresql://roster_owner:testonly@127.0.0.1:55432/roster' pnpm test:db
```

Run the browser tests against the built container image:

```sh
pnpm test:e2e
```

The Phase 5 browser suite checks directory search, filters, pagination, profile privacy and
the 390 px layout. The shell suite also asserts the newly visible directory and import
navigation items for each persona.

No business behavior, multi-user/company authorization,
backup/recovery or product-specific mobile usability is implemented or certified.
Add feature tests as the approved scope is implemented. There are no fake tests
claiming those requirements pass. Browser artifacts are synthetic shell captures.

CI uses Linux/amd64 GitHub-hosted runners and read-only repository permissions.
No private publisher, cloud credentials or real email/service accounts are used.
Local container tests prove local behavior; CI validates native Linux/amd64.
Neither proves managed Neon, Cloud Run or the desktop Neander Publish workflow.
