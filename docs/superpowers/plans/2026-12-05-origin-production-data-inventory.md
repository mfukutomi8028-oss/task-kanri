# Origin production data inventory and migration boundaries

> **Status: source-code inventory only. Production NO_GO.** This document is based on the current main Ver.683 source and the isolated Ver.574/576/582 migration candidates. It does not inspect live Firebase data or Console Rules.

## Legacy RTDB source and candidate target

The current public app connects to `rooms/{roomId}`. The lossless candidate in `security/classic-lossless-schema-v576.mjs` projects into `roomsV2/{roomId}`. The mapping below is a candidate shape, not an approved production migration.

| Legacy source | Candidate target | Treatment / unresolved point |
|---|---|---|
| `tasks` | `shared/tasks` | Deep JSON copy; includes comments, checklist, history, tags, recurrence and unknown fields. Relationship audit checks recurrence links, task-to-knowledge references and structured-detail types. |
| `schedules` | `shared/schedules` | Deep copy; `relatedTaskId` relationships are counted and checked against active tasks. |
| `knowledge` | `shared/knowledge` | Deep copy; `taskId` relationships are checked against active tasks. |
| `businessMemos` | `shared/businessMemos` | Deep copy. Creator/display-name fields remain legacy values; no automatic identity rewrite. |
| `taskStarts` | `shared/taskStarts` | Deep copy; keys are checked against task IDs. |
| `todos` | `personal/{uid}/todos` | Owner display name is mapped only through an explicit supplied identity map. Missing `ownerUid` is added only in the isolated synthetic projection. |
| `workflowV152.inbox` | `personal/{uid}/inbox` | Display-name partitions are mapped through the explicit identity map. Task references are checked. |
| `workflowV148.reminders` | `personal/{uid}/reminders` | Display-name partitions are mapped through the explicit identity map. Task keys are checked. |
| Remaining `workflowV152` fields | `internal/workflowV152Rest` | Preserved verbatim, including archives, duplicate metadata and unknown extensions. Archive IDs are not interpreted as automatic delete instructions. |
| Remaining `workflowV148` fields | `internal/workflowV148Rest` | Preserved verbatim. |
| `meta` | `internal/meta` | Preserved verbatim. Status settings have a separate candidate projection described below; the original meta is retained for recovery. |
| `personalStickyNotes` | `personal/{uid}/stickyNotes` | Isolated synthetic projection only. Legacy display-name owner keys are resolved with an explicit identity map and sticky-specific key checks. |
| Unknown top-level collection | None | Explicit NO_GO. The current migrator rejects source roots outside its allowlist. |

## Status settings

- `meta.statusesByUser` is handled by `planLegacyStatusSettings`. The legacy 12-character normalized owner key is treated only as a collision detector; it is not proof of identity.
- An exact external display-name-to-UID map is required. Ambiguous normalized names, duplicate users, invalid status lists and extra/unmapped owners remain blocked.
- `meta.statuses` (the legacy room fallback) remains preserved in `internal.meta`; it is not silently assigned to every user.
- The status planner always reports `NO_GO`, `identityApprovalVerified:false` and `deviceReconciliationRequired:true`. An eligible count is not approval to migrate or to grant write authority.
- Existing shared task status values and all status history remain part of the task record. The reviewed used-status rename/delete transaction is a separate operation after authenticated ownership and write authority are established.

## Data outside the legacy RTDB projector

These systems are not covered by the Ver.576 RTDB projection and require their own inventory, backup, restore and owner-mapping plans:

- Supabase Postgres records and Storage objects used by messaging, attachments and related activity.
- Firebase messaging roster/access/binding nodes such as `messagingRosterV1` and `messagingAccessV1`, including existing `personId` assignments and device approvals.
- Browser-local state such as layout, display mode, favorites, personal view preferences and local-only fallback data. These are device-scoped and cannot be reconstructed from the RTDB room snapshot.
- Any external file store, webhook, scheduled job or connector not represented in the legacy room snapshot.

No migration should assume these systems are empty because they are absent from the RTDB snapshot.

## Known audit limits

The read-only Ver.574 auditor checks known relationship families: schedule-to-task, knowledge-to-task, task recurrence, task-to-knowledge, task-start keys, inbox event task IDs, reminder task keys, duplicate targets, user-name collisions and the presence of known collections. It also counts archive entries without inferring their meaning.

It does not semantically interpret every arbitrary encoded reference in unknown nested fields, free-text memo/history, external Supabase rows or browser-local state. Ver.576 preserves unknown fields but preservation is not proof that every hidden reference is valid after a UID/room change. Any unresolved reference or collection must remain a manual blocker rather than be auto-rewritten.

## Persistence and rollback evidence

- Ver.576 is an in-memory schema projection. It never writes a destination.
- Ver.582 writes only fixed synthetic records to a local RTDB Emulator, verifies persisted round-trip equality and restores the previous synthetic target/source snapshot.
- The synthetic Emulator proof is not a production backup or restore rehearsal.
- RTDB empty arrays, nulls, empty maps and numeric-key maps may be normalized or elided; the candidate rejects unsafe values before staging. Real legacy data must be audited before any production plan is approved.
- A production backup must cover RTDB, Auth identity mappings, Supabase database and Storage attachments. Restore must be tested independently before cutover.

## Required next evidence

1. Read-only confirmation of the actual production project and applied Rules.
2. Complete source snapshot inventory, including external Supabase/Storage and local/device-only dependencies.
3. Explicit, administrator-reviewed UID mapping for every person and legacy owner partition; no display-name inference.
4. A lossless synthetic projection for every supported collection and relationship, including a defined treatment for all unknown or ambiguous references.
5. Independent encrypted backup and restore rehearsal across every backing service.
6. Full authenticated client read/write migration, legacy-client write shutdown, cache/version coordination and rollback procedure.

Until those conditions are met, no production database read/export, migration write, Rules deployment, Auth cutover or public release is authorized by this plan.

## Attachment backup consistency preparation (2026-12-08 JST)

Added the local read-only `security/attachment-backup-verification-v1.mjs` audit. Compare the independently collected full `workboard_attachments_v1` JSON export, the full `messagingV1` value and the separately backed up private bucket object bytes named by UUID. Require exact live message/person/room/conversation association and size/hash equality. Treat pending states, missing/unexpected files, deleted residuals and unlinked attached rows as blockers for operator review, never repair or delete them. Input/size limits and aggregate-only output are documented in the backup runbook. This is not a backup acquisition, provenance proof, restore command or migration transaction; Firebase Auth/Rules, whole RTDB, full Postgres schema/data and local-device inventory remain separate. Production NO_GO.
