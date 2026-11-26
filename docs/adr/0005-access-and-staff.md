# 0005. Access policies and staff lifecycle

## Status

Accepted.

## Context

Every route needs one tested answer to "may this person do this?", and HR needs to change
people (roles, reporting lines, email) and remove access without losing history.

## Decision

- **Policies are pure functions** in `lib/authz/policies.ts`, one per capability, over
  `(viewer, context)`. The relationship to a person (`self`, `direct_report`, `unrelated`)
  is read once per request by `relationTo()`.
- **Wrappers enforce them.** `authorizedAction`, `authorizedRoute` and `authorizePage`
  run maintenance check, sign-in, validation, policy and error mapping in that order. A
  refused policy looks exactly like a missing record (`NOT_FOUND`, 404).
- **A registry test fails the build** when an exported action or route handler lacks a
  policy tag. The allow-list is short and each entry says what guards it instead.
- **Integrity lives in the database.** Triggers refuse manager loops, a manager who is not a
  manager or HR admin, losing the last active HR admin (serialised by an advisory lock),
  demoting someone with reports, and an invalid fallback approver. They raise custom
  SQLSTATEs (`RS001`-`RS005`) that `mapPgError` turns into codes. Application checks only
  improve the message.
- **Saves are version-checked.** A stale save returns `STALE` with the current values and
  the UI offers them back.
- **Email change** is one transaction: revoke the open invitation, issue a new one if the
  person has not joined, delete reset tokens, delete sessions, audit the changed fields.
- **Deactivation keeps everything.** Status, reason and time are recorded, direct reports
  are reassigned in the same transaction, sessions are deleted, and after commit the ban is
  applied through Better Auth. If that call fails the same columns are written directly;
  access is blocked either way because `getViewer()` checks `staff.status`.

## Consequences

- New capabilities add a policy and a matrix row, nothing else.
- The fallback approver can be deactivated or demoted until the settings screen exists.
- Database errors for these rules are generic; names are added where the application knows them.
