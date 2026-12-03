# Security

Report suspected vulnerabilities privately through [GitHub security advisories](https://github.com/neanderhq/roster/security/advisories/new).
Include the affected revision, reproduction with fictional data and expected behavior.
Do not include account credentials, session cookies or live personnel records in public issues.

Supported fixes target the current main branch. CI audits the complete pnpm lockfile,
reviews dependency changes, runs extended CodeQL and scans the built runtime image.
The private Neander release pipeline independently scans tested immutable images before
registration, and rescans registered digests daily. Passing checks are evidence, not a
guarantee that a release contains no vulnerabilities. Existing projects receive fixes
through their ordinary update and Publish flow.
