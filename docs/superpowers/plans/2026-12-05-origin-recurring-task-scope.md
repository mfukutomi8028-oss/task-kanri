# Recurring task authenticated parity — next design checkpoint

Current staged planners intentionally require isExplicitNonrecurringTask and reject both outgoing and incoming recurrence links. Do not remove this guard globally to enable recurring task mutations.

Next steps:
- Inventory recurrence-series-v354.js, task-recurrence-termination tests, reservation-v657 and recurring-delete-v658 behavior. Confirm current recurrence rule schema, seriesId/parent/next links, completion and future-start reservation behavior, and legacy records.
- Define isolated recurrence-aware read projection and separate explicit recurrence commands. Preserve existing nonrecurring planner contracts. Design same-room, revision-bound, atomic writes with operation receipts and deterministic next occurrence, and ensure every affected series member and dependent reference is included in deletion review.
- Verify user-facing single/this-and-following/all deletion semantics and recurrence end conditions; preserve the approved future-start reservation behavior. Use synthetic fixtures only. Do not enable production until migration and integrated security checks are reviewed.

## Rule and initial creation checkpoint

- Added strict, browser-safe recurring rule validation, Japanese civil-day calculation, bounded calendar preview and next-occurrence / deadline-offset calculation in `security/task-recurrence-rule-v1.mjs`. Preserve count as the number of committed successors, not elapsed dates. Missing dates and impossible monthly/yearly occurrences are skipped without overflow. Weekday and last-weekday are Monday–Friday, not holiday-aware.
- Added a separate recurring-create command contract and root constructor in `security/task-recurrence-create-v1.mjs`. The existing detailed creation contract remains required for ordinary task fields; caller cannot provide server-owned series ID, occurrence date, generated count or links.
- Added internal `planRoomRecurringTaskCreationV1` to the staged task lifecycle planner. Reuse trusted identity and assignment checks, canonical task ID, capacity and receipt controls; use a separate room-bound digest. Reject incoming recurrence links, invalid or empty future series, and same-revision receipt inconsistencies. Ordinary task mutations remain nonrecurring only. This wrapper is deliberately NOT registered with the production HTTP adapter or browser transport.
- Source inventory: existing app recurrence rules, termination tests and reservation behavior inform these contracts. Legacy malformed or unreviewed rows are not repaired implicitly. New creation requires an actual future occurrence; this is an intentionally conservative candidate behavior, not a claim of full legacy feature parity.

Verification (2026-12-05 JST): new dependency-local rule tests 6/6 and create-helper tests 4/4 passed using Node v22.16.0. The ordinary creation contract used locally matches Git blob 4609c147b8e396dce9a60567a432eeec549d4009. Added integrated planner tests in `test-harness/task-recurring-creation-planner-v1.test.mjs`; full repository checkout failed DNS resolution, so those tests and cross-module integration were not executed. No regression suite, Actions dispatch, main merge, Firebase write or deployment. Independent review remains pending.

Next: review the full series and reciprocal links; implement a separate atomic completion planner, preserving committed successor counts, exactly-once receipts, child defaults and future reservation. Then implement scoped update/deletion with linked records and confirmation digests, and only after reviewed lifecycle coverage connect explicit HTTP/browser/UI capabilities. Do not expose partially functional recurring creation before the completion and deletion paths are ready.
