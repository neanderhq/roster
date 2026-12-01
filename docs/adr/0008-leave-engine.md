# 0008. Leave engine: submit, decide, recalculate, notify

## Status

Accepted. Builds on ADR 0007.

## Context

Leave must be requested, changed, decided and cancelled by different people at the same time
without ever spending a day twice, deciding the same request twice, or losing the reason a
number changed. The screens (a later phase) only call what this phase provides.

## Decision

- **Services, not screens.** `features/leave/service.ts` (submit, edit, HR-record, preview) and
  `features/approvals/service.ts` (approve, reject, withdraw, cancel) hold the rules. The Server
  Actions only wrap them with a policy. A service re-checks who may act, so a direct call is as
  safe as an action.
- **Validation order is fixed:** invalid dates, past date, two leave years, no working days, no
  approver, then (under the lock) not enough balance. Each has its own error code and writes
  nothing. HR recording skips the past-date check only.
- **Every state change runs in one transaction** that takes the holiday lock (shared), locks the
  person's entitlement, makes a conditional `UPDATE ... WHERE status = $from AND version = $v`,
  appends a history row, writes an audit row and queues its emails. Emails are sent after the
  commit.
- **Replays are free.** Repeating a change that already happened (same idempotency key, or the same
  approval by the same person) returns `replay: true` and writes nothing. A different outcome is
  `CONFLICT`; an old version of a still-open request is `STALE`.
- **Approvers are resolved when needed, never stored:** the requester's active manager, otherwise
  an active HR admin other than the requester, otherwise `NO_APPROVER`. Self-approval is refused
  by the policy (404) and by a `CHECK` constraint.
- **Holiday changes recalculate.** `onHolidaysChanged` takes the holiday lock exclusively, then the
  entitlement locks in (employee, year) order, and recounts pending requests and approved ones
  that have not started. A request left with no working days is withdrawn. Request writes take
  the holiday lock shared, so a submit racing a holiday change always ends up with the right
  count. A removed holiday may push a balance below zero; the balances page flags it for review.
- **History rows may repeat only when the status does not change.** Migration 0010 replaces the
  unique key on `(request, revision, to_status)` with a partial unique index that applies only
  to real status changes, so several recalculations of one revision can be recorded.
- **Timestamps come from the app clock** (`getClock()`), so replayed history keeps its dates.
- **Emails carry no free text.** Payload schemas have names, dates, day counts, a status and a
  link; the request note and decision note have no field to travel in, and rejections and HR
  cancellations say "The reason is available in Roster".
- **The acceptance seed replays history through the services.** About 600 requests (two years,
  five exact personas) are generated deterministically and loaded with the clock moved to each
  step, with a fake mail transport. Seeding twice leaves the same counts.
