# Origin linked schedule Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve existing-task association in isolated formal schedule creation/editing without enabling linked deletion or recurrence.

**Architecture:** Extend the existing schedule planner, review boundary and shared editor; the trusted room transaction owns all validation. Use optional relation command and preserve historical receipts.

**Tech Stack:** ES modules, Node test, existing Firebase Emulator, Playwright, no new dependencies.

**Spec:** docs/superpowers/specs/2026-12-04-origin-linked-schedule-design.md

## Global Constraints
- Exact reviewed base; continue on separate candidate while #1022 CI executes.
- No production assets, Rules, main merge, deployment or actual user records. Production NO_GO.
- Keep standalone create/update/delete and exact historical receipts intact; linked/recurring delete remains blocked.
- No new persistence or second schedule writer. No authority from labels, client-selected paths or projection hints.
- Local repo clone DNS currently unavailable; do not claim full local tests. Run fresh partial tests on exact verified files where possible, full CI before release.

## Review Focus
- Task disappears or revision changes between review and commit: reject without writes.
- A formerly linked task is missing or malformed: stay read-only, no silent repair.
- Old command replay after task changes: historical exact ACK only, no new mutation.
- Relation-only edit (including unlink) must not be treated as no-change; no accidental schedule or task deletion.
- Selection disappears on account/permission change: clear private DOM and pending review; retain only allowed same-scope uncertain operation.

### Task 1: relation-aware trusted planner

**Files:** Modify security/staged-schedule-write.mjs; add test-harness/staged-schedule-relation.test.mjs. Retain test-harness/staged-schedule-write.test.mjs and staged-schedule-selection-overlap.test.mjs.

**Interfaces:** Extend validStagedScheduleIntent; projectStagedScheduleEditor(row,id,tasks=undefined); reviewStagedScheduleIntent(rows,meta,intent,scope,tasks=undefined); planStagedScheduleWrite(room,intent,trusted) unchanged outer signature. Keep delete predicate independent.

- [ ] Write failing tests using canonical task-a revision 4 and canonical nonrecurring schedules: create with relation stores task-a; unchanged linked update preserves task-a; link-only update and explicit unlink change schedule revision only; missing task, expected revision 3, forged fields, malformed IDs, unknown linked schema, dangling/recurring row deny; viewer/invalid approval denies; input room deep-equal on denial; linked schedule delete and linked task delete blocked.
- [ ] Test historical receipts: original v1 and v2 literal fixtures replay, relation command replay remains exact even after target revision 5, changed relation under same requestId rejected. Ensure unrelated tasks and private data deep-equal; relation-bearing overlap review digest rejects changed target or intent.
- [ ] Run node --test test-harness/staged-schedule-relation.test.mjs; record expected failures before implementation.
- [ ] Implement minimal relation handling in existing planner and review helper. Only valid relation object, own-property checks, bounded same-room task map, scope and revisions; nonrecurring linked edit predicate separate from delete; v3 digest when relation present (including relation-only update), new relation-aware overlap confirmation domain only on relation intent; preserve original v1/v2 bytes.
- [ ] Run new tests plus staged-schedule-write.test.mjs, staged-schedule-selection-overlap.test.mjs, staged-schedule-projection.test.mjs and staged-task-lifecycle.test.mjs; zero failures. Commit planner/tests together after exact blob checks.

### Task 2: authenticated review and projection

**Files:** Modify test-harness/staged-auth-ui-v580/formal-preview-http.mjs; existing staged-schedule-review-http.test.mjs and staged-schedule-projection.test.mjs; formal-write-emulator.mjs.

**Interfaces:** Extend existing POST /formal/schedule-review only; pass already-scoped task map into review; board projection uses existing rawTasks. Optional linked editor metadata relatedTaskId is emitted only for valid linked row, no broader disclosure.

- [ ] Write failing tests: minimal linked editor metadata for editor, absent for viewer and dangling link; read exact tasks collection when needed and no new private/parent reads; malformed commands, cross-room attempts, permission change during read, target revision change all deny; review is read-only.
- [ ] Implement bounded fixed read with existing first/last scope fence and task map validation; preserve ordinary independent review and all deletion routes. Add real Emulator test with synthetic task; verify relationship, unchanged task, stale review rejection and same ID replay.
- [ ] Run staged-schedule-review-http.test.mjs, staged-schedule-projection.test.mjs and complete authorization/Emulator gate; new marker FORMAL_ORIGIN_SCHEDULE_RELATION_HTTP_EMULATOR_PASSED. Commit.

### Task 3: existing browser transport and editor

**Files:** Modify formal-board-transport.mjs, formal-schedule-editor.mjs, formal-ui.mjs and index.html in test-harness/staged-auth-ui-v580; tests/fixtures/staged-formal-account-ui.mjs, tests/staged-formal-account-ui.spec.mjs; existing staged-schedule-review-transport.test.mjs and staged-schedule-submit.test.mjs; formal-browser-emulator.mjs.

**Interfaces:** Extend existing relation-aware field binding; select from board.tasks ID/title/revision; exact review command and captured nested relation. Keep existing reviewSchedule/writeBoard methods and immutable pending command.

- [ ] Write transport tests for exact relation serialization, malformed relation, stale authority; editor tests for preserved linked task, explicit unlink, unchanged relation omitted, missing choices block rather than silently unbind. Add browser tests for create/update, cancellation, stale task conflict, account switch while reviewing, identical retry, linked delete hidden.
- [ ] Run failing test set; implement existing field binding and transport extension, no independent editor; render a task selector with none option and title, default to existing link, validate revision from selected row; keep linked deletion disabled. Refresh on definitive conflict without automatic rebase. Preserve read-only legacy/recurring display.
- [ ] Run unit tests and browser tests; add actual browser Emulator relation scenario (verify persisted schedule relationship and unchanged task, restore synthetic data in finally). Require FORMAL_ORIGIN_SCHEDULE_RELATION_BROWSER_EMULATOR_PASSED.
- [ ] Run full npm test on complete checkout or GitHub Actions, review every failed test by name, independent review, read back commit SHA. Keep production NO_GO.

### Task 4: handoff and further design
- [ ] Only after green integrated CI, record coverage and remaining limitations. Design separate reverse task creation/dependent deletion contract, then copy and recurrence contracts according to spec. Do not broaden this increment merely to unblock related deletion.
