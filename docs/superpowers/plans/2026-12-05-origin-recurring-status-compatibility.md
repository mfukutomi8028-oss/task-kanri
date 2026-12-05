# Origin recurring-task status compatibility Implementation Plan

Development-only checkpoint. Do not merge, deploy, create a CI PR or run regression tests.

**Goal:** Allow validated recurring-task occurrences to participate in safe non-completion status changes and custom-status retirement without altering recurrence generation, parent/child links or recurrence rules.
**Architecture:** Add a bounded whole-series recurrence guard. Reuse it for the existing shared-status review and ordinary status lifecycle planner. The status-row builder remains the sole row mutator and preserves every recurrence field. Expose only a boolean completion policy to the browser.
**Tech Stack:** Node ES modules, existing trusted room planner, loopback formal preview and browser status editor.

## Decisions and constraints
- User explicitly requested skipping regression. No full/partial regression, no Emulator suite, no CI dispatch, no GitHub Actions run. Add focused tests for future use but do not execute them. Minimum static source/markup inspection only.
- Preserve the existing delete/knowledge guard: deleting a task still requires explicitly nonrecurring shape and separate reviewed dependency handling.
- Recurrence membership is discovered from stable rule series IDs and bidirectional parent/next links. Validate known recurrence kinds, exact rule field allowlist, date/rule bounds, task-key shape, reciprocal live links, cycle absence, duplicate occurrence dates and all connected series members.
- Support known gaps left by the existing "this one" and "following" series-deletion semantics. A missing parent is accepted only when the series ID or a surviving predecessor link explains the gap. Missing next pointers are preserved, never repaired by status changes. A fully disabled historical chain may be reviewed only when at least two nonrecurring rows remain linked and the live links are reciprocal.
- A status-only change preserves the complete recurrence object, recurringParentId and nextRecurringTaskId. It does not create, delete, re-date, re-parent or regenerate an occurrence. Bulk retirement target status is already constrained to a non-completion destination.
- Individual recurring task status changes may move between non-completion statuses, including reopening a completed occurrence. Completion is blocked on this path because it must atomically create or reconcile the next occurrence. The browser receives only recurrenceCompletionBlocked=true; the trusted planner independently rejects completion. Nonrecurring completion remains unchanged.
- Shared status rename/delete now includes all affected validated recurrence occurrences. It still changes only rows whose current status matches the retired label, not every occurrence in the series. It preserves the other members and all series links.
- No changes to recurrence scheduling, series creation, task deletion, recurrence settings UI, knowledge dependencies, authorization roles, Firebase Rules, production data or main. This is not formal release approval.

## Checkpoint
- [x] Confirm current GitHub admin permission and parent branch head feature/origin-account-auth-shared-status-ui-dev at 15e0e580597f4ad9892a89539a48387d1af37dba.
- [x] Add isReviewableTaskStatusRecord, isRecurringTaskStatusRecord and a minimal recurrence policy projection to the existing recurrence guard. Keep isExplicitNonrecurringTask unchanged for deletion.
- [x] Reuse the recurrence guard in shared-status review and the ordinary task status lifecycle planner.
- [x] Preserve recurrence metadata through the existing task status row builder; allow only non-completion transitions for recurring records.
- [x] Add a browser-only completion block and explanatory status hint. The server planner is authoritative.
- [x] Add 16 focused behavior cases for ordinary rows, active series, deleted roots, skipped/deleted occurrences, cadence changes, disabled historical chains, malformed links/rules, duplicate dates, metadata preservation, bulk rename/delete, stale review, recurring completion rejection and ordinary completion. Not executed under the user's no-regression instruction.
- [ ] Browser runtime, Firebase Emulator, regression suite and independent review not performed. Do not infer runtime or release readiness from static checks.
- [ ] Next: implement a trusted atomic recurring-completion transaction that calculates the next occurrence, updates the current row's idempotency link and creates exactly one child. Then address recurrence edit/delete scopes and knowledge links separately.
