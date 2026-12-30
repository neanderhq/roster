# 0016. Carrying unused days into the next year

Status: accepted

## Context

Every January HR had to type an opening balance for each person.

## Decision

- **A limit for the company** (`company_settings.carry_over_limit`, 5 to start, half days allowed).
  Days above it are not kept. 0 means that nothing is carried over.
- **HR starts it** on the Balances page, for last year into this one or this year into the next. A
  preview names everyone whose number changes. Applying it sends the fingerprint of that preview, and
  a different result is refused, so what HR saw is what happens.
- **It sets the opening balance** of the new year and remembers its own part in
  `leave_entitlements.carried_over`. Running it again replaces only that part. An opening balance HR
  typed in has no such part and is never touched.
- **Never below zero:** a number that would shrink below days already planned stays, and the preview
  says so.

## Consequences

- Migration 0018 adds two columns. No balance changes until HR carries days over.
- Carrying over saves an allowance for the new year for the people it changes, so a default allowance
  changed later for that year does not reach them. The window says this.
- Carried days do not expire. To undo a run, set the limit to 0 and run it again.
