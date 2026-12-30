# 0014. Joiners, leavers and reminders

Status: accepted

## Context

Someone who joined in July had a whole year's allowance. Leave of someone who left stayed open, a
request nobody answered was never mentioned again, and a cancelled or expired invitation looked
the same as an open one.

## Decision

- **Start date** (`staff.start_date`, optional). In that year a person gets a twelfth of the default
  allowance for each month from the month of their first day on, rounded up to a half day.
  `part_year_allowance()` in the database and `partYear()` in `lib/allowance.ts` have the same rule;
  a test compares them. Without a start date nothing changes.
- **Changing the start date** changes an allowance that still is the usual one for that person. One
  that HR set by hand stays. The change is refused when leave lies before the new first day.
- **Deactivating closes open leave** in the same transaction: waiting requests are withdrawn, and
  approved leave that has not started is cancelled. Leave that has started stays. HR sees the list
  before confirming, and the manager is told about approved leave that was cancelled. Reactivating
  does not bring leave back.
- **Reminders** are queued by the scheduled outbox job: the first after 3 days, later ones every 7
  days, to whoever decides the request at that moment. The key of each email contains the request,
  its revision and the number of the reminder, so a repeated run sends nothing twice. After a long
  pause one reminder is sent, not all that were missed.
- **Invitations** show whether they are open, expired or cancelled. Someone who never joined can be
  removed for good when no leave, balance change or direct report hangs on them. The activity log
  keeps a `staff.removed` row.

- **Nobody approves their own leave**, HR admins included. Their manager in the org chart does; HR only
  when there is no active manager. Someone without a manager is pointed out when inviting, editing,
  importing and deactivating, and saving stays possible. When nobody can approve, the message says that
  an HR admin has to choose a manager, with a link when the reader is one.

## Consequences

- Migration 0016 adds an empty column. Allowances and balances do not change.
- Reminders need the schedule from the runbook. Without it no reminder is sent.
- A leaving date in the future is not supported: HR deactivates the person on the day.
