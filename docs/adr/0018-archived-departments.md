# 0018. Archived departments

Status: accepted

## Decision

A department can be **archived** (`departments.archived_at`). People in it stay. Nobody is added to it
from a form, an invitation or an import; the server refuses it. Filters show it while someone is still
in it. Only an empty department can be deleted.

## Consequences

- Migration 0019 adds one column. Every department starts as not archived.
- The full export and its restore carry the column. As before, an export is restored into the same
  release that made it.
