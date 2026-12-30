# 0013. Kinds of leave, half days and working days per person

Status: accepted

## Context

Every request was a whole number of days, Monday to Friday, and came out of the yearly allowance.
Sick leave and part-time weeks could not be recorded correctly.

## Decision

- **A request has a kind:** annual, sick, unpaid or parental. Only annual leave uses the allowance.
  The database function `uses_allowance()` decides it for every balance and `lib/leave-kinds.ts` has
  the same rule for the app; a test compares the two. To change the rule, change both.
- **Half days are the ends of a request:** `starts_at_noon` and `ends_at_noon`. A morning ends at
  midday, an afternoon starts at midday, and a longer request can do both. `leave_span()` turns a
  request into half days, so the overlap constraint lets a morning and an afternoon share a date.
- **Day counts are doubles** limited to halves by check constraints. Halves are exact in a double,
  and the driver returns numbers, so whole days look the same as before.
- **A person has working weekdays** (`staff.working_weekdays`, ISO numbers, Monday to Friday unless
  HR changes them). A change recounts open leave exactly as a holiday change does.
- **Colleagues never see the kind.** `v_team_absences` has no column for it, so the calendar, "Who's
  away" and "Also off" cannot show it. No email contains it. The person, their manager and HR see
  it on the request, in lists and in the CSV files they can download.

## Consequences

- Migration 0015 marks every existing request as annual leave in whole days. Days and balances
  do not change.
- Employees still cannot request leave for a past date; HR records it with "Record leave".
