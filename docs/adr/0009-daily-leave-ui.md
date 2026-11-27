# 0009. Daily leave screens

## Status

Accepted. Builds on ADR 0008.

## Context

People ask for leave, managers decide it, and both need to see where they stand without
learning the rules. The engine already enforces every rule; the screens must stay thin.

## Decision

- **Pages are server components that read through `features/*/queries.ts`.** Small client
  components handle only the form, the decision buttons and dialogs. Every mutation calls the
  Phase 7 actions; no screen writes SQL or re-implements a rule.
- **The request form previews before it submits.** A debounced call to the preview action
  shows working days, the approver and the balance afterwards. Submit stays disabled until the
  preview for the exact dates succeeded, and a per-mount idempotency key makes a double click
  or retry harmless. Text date inputs sit beside the calendar so the form works by keyboard.
- **Approvals.** HR sees requests that are theirs (own reports, or people with no active
  manager) and can widen the list to everything pending. A request someone else decided first
  shows "Already approved by Mia at 10:42" and a reload button instead of an error.
- **Navigation badge.** The layout counts waiting approvals for managers and HR and passes it
  to the menu, which shows it as text for screen readers.
- **Privacy.** Notes appear only on the request's own page for the employee, their manager
  and HR. Team lists and "out this week" come from `v_team_absences`, which has no notes.
- **Deterministic browser tests.** The auth container runs with a fixed clock
  (`ROSTER_FIXED_NOW`, accepted only for local origins), so "today" in the seeded data is stable.

## Consequences

Visual regressions are caught only by axe, overflow and journey checks; there are no
screenshot baselines. The balance shown after approving counts the request itself as pending,
so a fallback approver sees the same number the employee saw when submitting.
