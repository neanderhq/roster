# 0006. CSV import from a reviewed preview

## Status

Accepted.

## Context

HR needs to add or update many people at once, but a bulk upload is too risky to apply
blind. The rules that protect reporting lines and HR access also run in the database, and
the leave entitlement columns in the template are for a later phase.

## Decision

- **The stored preview is authoritative.** `createPreview()` parses and validates the file,
  stores the classified rows in `import_rows`, and cancels the uploader's previous
  `previewed` batch in the same transaction. `applyBatch()` reads those stored rows and
  never re-parses the original upload.
- **One preview per uploader.** A partial unique index allows only one `import_batches`
  row with `status = 'previewed'` for each uploader. A new upload automatically cancels
  the old preview.
- **Apply is one all-or-nothing transaction.** Missing departments are created by
  case-insensitive `citext` name, new people are created through the same path as
  `inviteStaff()` with status `invited`, and changed people use the staff update logic
  without the version check because the stored preview is the reviewed change. Invitation
  emails are queued only when HR ticks "send invitations". Manager ids are resolved after
  every person in the file exists, so a row may name a manager created later in the batch.
- **Audit and email stay separate.** The apply transaction writes one audit row per
  changed person plus a summary `import.applied` row, then marks the batch `applied`.
  Queued emails are drained only after the database commit.
- **Database rules fail the batch, not silently.** Preview validation maps the staff guard
  SQLSTATEs to row-level errors: `RS001` manager loop, `RS002` manager role, `RS003` last
  active HR admin, `RS004` demotion with direct reports and `RS005` fallback approver.
- **Leave columns wait.** `annual_allowance` and `opening_balance` are validated and stored
  on preview rows, but apply does not write entitlements yet. The leave phase will extend
  `applyBatch()` and the UI explains that they take effect once leave balances are enabled.
- **Old imports disappear.** `cleanupImports()` deletes applied or cancelled batches and
  their rows 30 days later. The jobs route calls it in the same scheduled request as
  outbox cleanup.

## Consequences

- HR can correct errors from the preview before any staff record changes.
- A file with an error row cannot be applied, and one rejected row rejects the whole apply.
- New people receive the same invitation tokens and emails as people invited individually.
- The previewed upload is discarded when HR uploads a replacement, so each HR user has
  only one active review at a time.
