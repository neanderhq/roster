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
- UI: the shared Neander look. `components/house/` holds the common shell, motion, sign-in, theme and
  styles; keep those files unchanged and set only the logo color (`--product-mark`) in `app/style.css`.
  Import order in `app/layout.tsx` matters: `standard.css` comes last. Every UI change still follows
  the shared safeguards: no axe violations, no sideways scroll from 375 to 1440 px, status colors
  always paired with a label, light and dark theme,
  44 px touch areas on phones (rules in `app/style.css`), text at least 12 px, 24 px page titles
  and sentence case.
- Use `template:seed` for new reusable installations; `db:seed` profiles are mutable isolated test fixtures only.
