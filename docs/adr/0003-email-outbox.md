# 0003. Email outbox with delivery after commit

## Status

Accepted.

## Context

Several features send email as a result of a change: an invitation, a password reset, a
leave decision. Two things must not happen: an email for a change that was rolled back,
and a committed change whose email is lost. Roster runs on Cloud Run, where CPU is
throttled as soon as a response has been sent, so work started after the response may
never finish.

## Decision

- **Outbox row in the same transaction.** `enqueueEmail(tx, ...)` inserts into
  `email_outbox` inside the caller's `withTransaction()`. The email exists if and only if
  the change commits.
- **Delivery awaited after commit.** Actions call `drainAfterCommit(ids)` once the
  transaction has committed and await it, with a 4 second budget, so the send happens
  while the request still has CPU. Errors are caught and logged, so a send failure never
  fails the user's action. Whatever is not sent stays in the outbox.
- **Claiming with `FOR UPDATE SKIP LOCKED`.** A drain claims due rows by moving them to
  `sending` with a two minute `locked_until`, so concurrent drains never take the same
  row. A row whose sender crashed becomes claimable again when its lock expires.
- **Retries.** A retryable failure (network error, 429, 5xx) sets the row to `failed`
  and schedules the next attempt 1, 5, 30, 120 and 720 minutes after the 1st to 5th
  failed attempt. The 6th failure marks the row `dead`. A permanent failure (any other
  4xx) is `dead` straight away.
- **Idempotency keys.** Each email has a caller-chosen unique key. The database rejects a
  second row with the same key, and the key is sent to Resend as `Idempotency-Key`, so a
  retry after a lost response does not send twice. Keys are derived from the event that
  causes the email, for example `invite:<invitation id>`.
- **Privacy.** The payload is set to NULL once the email is sent. Logs carry the kind, the
  recipient's domain and the row id, never an address, a link or a token. Provider error
  text is stripped of links and addresses before it is stored or logged.
- **Scheduler is optional.** `POST /api/jobs/outbox` (bearer `JOBS_SECRET`) drains up to
  50 rows and removes expired ones. Without a scheduler, retries happen on the next
  mutation or through a manual retry.

## Consequences

- A request that sends email waits for the provider, up to the budget.
- Delivery is at least once from the outbox's point of view and at most once from the
  recipient's, thanks to the idempotency key; Resend keeps keys for a limited time, so a
  row retried after that window could in theory send again.
- Templates are validated against a per-kind Zod schema when the row is written and again
  when it is rendered, so a bad payload fails in the caller, not in the background.
