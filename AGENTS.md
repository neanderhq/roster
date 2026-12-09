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
- UI path (Clone Lab user-interface-framework skill): **existing design**. Roster vendors shadcn/ui
  components but is not on Neander's shadcn foundation and has no design framework, so it keeps its
  own tokens in `app/style.css` (indigo accent, Inter, status colors always paired with a label).
  Its main job, a staff directory with leave approvals, has no clear catalog match. Moving to the
  stock neutral shadcn theme would be a migration and needs an explicit request. Every UI change
  still follows the shared safeguards: no axe violations, no sideways scroll from 375 to 1440 px,
  44 px touch areas on phones (rules in `app/style.css`), text at least 12 px, 24 px page titles
  and sentence case.
- Use `template:seed` for new reusable installations; `db:seed` profiles are mutable isolated test fixtures only.
