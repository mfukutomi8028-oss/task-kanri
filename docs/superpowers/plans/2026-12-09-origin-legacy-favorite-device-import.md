# Legacy favorite device reconciliation and import

Status: candidate source only; production disabled. The import file is a
user-controlled local display preference, not an authorization credential.

## Operator preparation (per device / browser profile / origin)

1. Preserve the legacy device data and obtain the approved migration roster and
   task-ID mapping. Independently confirm the owner of the browser profile,
   room, old display name and destination UID. A matching name or file UID
   alone is not identity proof. Do not enumerate other users' favorite values.
2. The old application uses
   `system-task-favorites:<legacyRoomId>:<sanitizeUser(legacyDisplayName)>`.
   sanitizeUser is NFKC normalization, removal of all whitespace and the first
   12 UTF-16 code units (app.js). If multiple users share that normalized key,
   or ownership is uncertain, do not copy it automatically. Ask the owner to
   reconstruct their preference from authorized visible tasks instead.
3. With ownership confirmed, read only that exact legacy key in the original
   browser profile, using the browser's developer tools Application/Storage
   panel. The value is a JSON array of task ID strings. Do not delete or change
   it. Do not export unrelated storage, cookies, tokens, titles or patient data.
   If old task IDs changed, map them to the reviewed destination task IDs; do
   not assume identical IDs or use display-title matching. Keep unresolved
   records in the operator's reconciliation record, not the import package.
4. Create a UTF-8 JSON file with exactly these four fields, substituting the
   reviewed destination room/UID and reviewed task IDs. All example values are
   synthetic. Do not add the file to GitHub, send it to an external service or
   leave it on a shared workstation.

```json
{"format":"origin-favorites-import-v1","uid":"example-user","roomId":"example-room","taskIds":["example-task-1","example-task-2"]}
```

## Candidate workflow

Enable `enableTaskFavorites` and `enableLegacyFavoriteImport` only in the
isolated, approved formal candidate. The user logs in, opens the old-favorites
import panel and selects their own reviewed file. Scope and current authorized
active/reserved task IDs are checked before any preference storage read. The
preview shows eligible task names and counts of registered, unreadable and
out-of-scope tasks. No unauthorized task IDs are displayed. Every candidate
is initially unselected. The user chooses additions and confirms; previously
removed preferences may be intentionally added again only through selection.
Existing favorites and the legacy source are preserved. No network upload.

A board refresh, scope loss or closed panel discards the transient preview.
LocalStorage writes are per task, not a multi-key transaction or cross-tab CAS.
On failure stop and report only the count read back successfully, re-review
before attempting the remaining additions. No automatic rollback or retry.

Actual device ownership, old/new ID mapping and end-to-end import on Windows
and iPhone remain release evidence. Do not use this procedure to bypass the
existing migration, backup, restoration or production activation gates.
