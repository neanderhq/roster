# Roster template contract

Catalog ID `roster`, title **Roster**, category **HR & Leave**.
The manifest is `.neander/template.yaml`; the canonical runtime/migration recipe
is `.neander/compose.yaml`. Shared contract tooling is pinned by trusted
release configuration at backend commit
`ebbb00a8b7dc93c58923120552f09c18fa9e0e77`.
Clone Lab release guidance was read at
`630d674a0b3c7fd9fced0c12e41479239a63f158`.
Those private tools are deliberately absent from app CI.

Node is 24.22.3, pnpm 11.18.0, disposable test database profile `postgres`,
maintained runtime base profile `alpine-3-24`. The final stage uses the
pinned official Alpine base and copies the exact Node binary from its separately
pinned Alpine build stage. It installs distro updates, certificates and native
libraries and runs as UID 1000 without a shipped Node package manager.

The shared verifier installs, runs `pnpm verify`, executes the existing database
suite, builds the recipe and runs normal versioned migrations. `pnpm test:template`
explicitly initializes fictional data in the disposable test database and tests its exact image.
After installing the locked dependencies and Playwright Chromium, run `pnpm gallery`
with Docker running. It builds the app, seeds a disposable PostgreSQL container
and captures the HR dashboard cover, directory and calendar in that order under
`.neander/screenshots/`. Include all three validated PNGs on the application PR.
Never include a sign-in password, invite token or live personnel record in a capture.

The accepted app originally used Debian/glibc. The updated Debian 12.15 candidate produced 25 high/critical OS scanner findings.
The onboarding candidate therefore selects the existing maintained Alpine 3.24/musl
profile; this scoped repair was communicated during onboarding.
This source change does not modify the existing customer deployment. Native
and browser qualification must pass on the new image before release.

## Qualification limits

- Static contract validation, local runtime verification, immutable image
  publication and catalog registration are separate outcomes. Check the external
  onboarding receipt for their actual status and exact source/image revisions.
- Real managed SES delivery, runtime credential refresh and published scheduled
  callbacks need ordinary fresh-project preview/Publish qualification. Local
  fixture tests and fake mail do not establish provider behavior.
- Direct SES can duplicate an ambiguously accepted submission on retry; the
  app does not promise exactly-once delivery. SES acceptance does not prove
  recipient delivery. Fictional `.test` mailboxes cannot receive messages.
- Loopback origins cannot receive AWS callbacks, and private cloud previews
  require viewer authorization. Callback acceptance is qualified on a published
  HTTPS app with its job bearer authentication.
- Leave is counted in full and half days, for one company and one country. No hourly leave, payroll or multi-company
  administration is advertised. Business restore intentionally excludes
  credentials and sessions, requiring invitations to restore access.
- Browser emulation is not actual-phone testing. No physical-phone,
  screen-reader, managed-preview or real-recipient result is inferred from CI.

App CI preserves the original policy/app/production suites and adds full-lockfile
dependency audit, dependency review, extended CodeQL, pinned Actions, weekly
Dependabot and actual runtime Trivy vulnerability/secret scanning. GitHub security
settings, required check registration and image/catalog promotion are maintainer
steps verified by the separate trusted release workflow.
