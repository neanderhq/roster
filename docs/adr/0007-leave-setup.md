# 0007. Leave setup: working days, holidays and balances

## Status

Accepted.

## Context

Before anyone can request leave the system needs one way to count working days, a holiday
list, settings, and balances that cannot be double-spent when two people (or two tabs) act at
once. Leave must be traceable: every number on screen has rows behind it.

## Decision

- **One date library.** `lib/dates` is the only code that counts leave days. Dates are
  `YYYY-MM-DD` strings (`IsoDate`), weekdays come from `Date.UTC`, and "today" is computed in the
  company time zone from the app clock. ESLint rejects `getDay()` and `getUTCDay()` elsewhere.
  A leave year is the calendar year.
- **Balances are derived, never stored.** `available = allowance + opening + adjustments - used -
  pending`, read from the `v_balance_summary` view. Adjustments are append-only (trigger plus no
  `UPDATE`/`DELETE` grant for the app role). The split of "used" into taken and upcoming needs
  today's date, so `features/balances/queries.ts` computes it; the view does not.
- **One lock per person and year.** `lockEntitlement()` creates the entitlement from the company
  default (`INSERT ... ON CONFLICT DO NOTHING`), locks it with `FOR UPDATE`, then reads the view.
  Every write that changes a balance calls it first and checks the result under the lock, so two
  parallel -3 adjustments against 4 days cannot both succeed. A test pauses between the read and
  the write to prove it.
- **The request tables exist now, the engine comes later.** `leave_requests` carries every check
  (date order, one leave year, positive days, no self-decision) and an exclusion constraint
  that rejects overlapping pending or approved requests per person. `leave_request_events` is
  append-only. `v_team_absences` exposes approved requests without any note column.
- **Holiday changes go through a hook.** Every holiday change calls `onHolidaysChanged(tx, dates)`
  in the same transaction. It does nothing yet; the engine will recalculate affected requests there.
- **Saves are version-checked** (settings, holidays, entitlements) and return `STALE` with the
  current values. Pasting holidays is all-or-nothing and names the first bad line.
- **Allowances in the CSV import.** `applyBatch()` now writes the `annual_allowance` and
  `opening_balance` columns, replacing the "leave columns wait" decision in ADR 0006. It calls
  `setEntitlementIn()` for the current leave year (company time zone) in the import transaction,
  in ascending staff id order and without a version check. A blank cell leaves that figure
  as it is, and a change that would make a balance negative refuses the whole import.

## Consequences

- Phase 7 builds submit, edit, decide and cancel on `lockEntitlement()` and the request tables.
- A balance shown anywhere can be explained from rows in `balance_adjustments` and `leave_requests`.
- Removing a holiday is safe today because no request exists to change.
- A fallback approver who is later deactivated is only flagged on the settings page; closing that
  completely needs a database rule on `user` and `staff`.
