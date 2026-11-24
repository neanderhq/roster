# Verification coverage

| Check | What it establishes |
| --- | --- |
| TypeScript and ESLint | Framework code/type/style checks |
| Health unit test | Public JSON health contract without credentials |
| Repository operator tests | Private creation payload; required checks/reviews; publication rejection for changed SHA, absent acceptance or a newer failed CI attempt |
| Production image test | Real Docker build, non-root entrypoint literal values, HTTP health/404/static assets, rendered shell, container restart and390px overflow smoke |
| UI gallery E2E (`pnpm test:e2e`) | Against the built image: `/dev/ui` has zero axe violations, no horizontal overflow at 390 px, every control reachable by Tab with a visible focus ring; `/dev/ui` returns 404 without `ENABLE_DEV_UI` |
| Synthetic company tests | The generator is byte-identical to the committed snapshot and has the exact counts, a loop-free hierarchy and the personas; seeding twice leaves identical rows; the clock honours test and E2E overrides and refuses a frozen clock for non-local origins |

No authentication, database, business behavior, multi-user/company authorization,
backup/recovery or product-specific mobile usability is implemented or certified.
Add feature tests as the approved scope is implemented. There are no fake tests
claiming those requirements pass. Browser artifacts are synthetic shell captures.

CI uses Linux/amd64 GitHub-hosted runners and read-only repository permissions.
No private publisher, cloud credentials or real email/service accounts are used.
Local container tests prove local behavior; CI validates native Linux/amd64.
Neither proves managed Neon, Cloud Run or the desktop Neander Publish workflow.
