# Development guidance

- Read README.md for the pinned runtime, setup and check commands.
- Use feature branches and PRs. Keep required CI and branch protections intact; do not add automatic review assignments or required approvals.
- Run `pnpm verify` and relevant production checks for code changes.
- Before Next.js changes, read the installed `node_modules/next/dist/docs/` guide.
- Keep secrets in ignored local environment files, never in source or logs.
- Update `.neander/compose.yaml` with any new runtime requirements; keep migrations
  explicit and use isolated test data when persistence is added.
- Publish approved source through Neander without bypassing protected-main rules.
- Owner has accepted delivery and authorized MIT template release. Keep public source free of credentials and real personnel data.
- Preserve the existing Roster design. This onboarding changes runtime/initialization, not its visual system.
- Use `template:seed` for new reusable installations; `db:seed` profiles are mutable isolated test fixtures only.
