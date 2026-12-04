# Origin dependent task deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve related schedules while deleting an eligible task and clearing its associations atomically.
**Architecture:** Add a read-only review using existing trusted schedule/task planners on discarded candidates. Then extend the same task-lifecycle delete operation with exact impact approval and existing room transaction, no second writer.
**Tech Stack:** ES modules, Node test, existing Firebase Emulator and Playwright; no new dependency.
**Spec:** docs/superpowers/specs/2026-12-04-origin-dependent-task-delete-design.md

## Global Constraints
- Separate child branch; preserve current #1022 and #1024 CI. Production NO_GO.
- First increment only canonical nonrecurring schedule unlink. Knowledge, recurring, unknown and private dependencies block. No related record deletion or production data changes.
- Existing standalone delete, task/schedule creation and historical receipt digests unchanged. Review is not a reservation, permission or write.
- Bounds: 50 affected schedules, 500 tasks/schedules each, 100000 room nodes, 2 MiB serialized room, depth 64. Read boundary still needs production indexing.
- No client-supplied actor/path; verified same-room scope; explicit confirmation, no silent rebase or partial success.

## Review Focus
- A new linked schedule or same-revision changed title after review must invalidate confirmation.
- A private/unknown/knowledge dependency must deny without exposing it.
- Corrupt/recurring/lossy schedule, child operation collision, invalid identity or stale task must fail closed.
- An old exact receipt after subsequent edits/deletions must not execute another mutation.
- Large/deep or malformed room must fail closed with bounded work.

### Task 1: pure deletion impact review
**Files:** security/staged-task-lifecycle.mjs; new test-harness/staged-task-delete-review.test.mjs.
**Interface:** reviewStagedTaskDeletion(room,intent,scope) -> {status:'eligible',task:{id,title,revision},schedules:[{id,title,startAt,endAt,revision}],confirmation} or exact {status:'conflict'|'unreviewed'|'forbidden'}. Internal prepareReviewedTaskDeletion(room,intent,trusted) returns only internal candidate or deny; deterministic child unlink IDs derived from actor/requestId/schedule ID with separate domain.
- [ ] RED tests: two real linked schedules created by existing planners, read-only exact minimal ordered response, same fingerprint under key reordering and unrelated changes, changed task/schedule semantic/revision/member set/request or scope invalidates, unauthorized denies, stale/corrupt/recurring/unknown/knowledge/private refs fail closed, child collision and limits deny, standalone review and already-used ID. Assert input deep-equal and old delete still refuses linked task.
- [ ] Implement pure helper; validate bounded JSON room, re-use schedule writer for each exact unlink and task writer for final discarded candidate. Canonical hash selected complete records with actor/scope/command; no raw private references returned.
- [ ] GREEN new test plus existing task lifecycle, composite creation, schedule write, relation and overlap suites. Commit exact tested source and tests.

### Task 2: trusted atomic delete approval
**Files:** security/staged-task-lifecycle.mjs; extend same tests.
- [ ] RED: missing/wrong/stale approval leaves whole room unchanged; exact approval one commit removes task, increments all affected schedule revisions and clears link, no unrelated field changes, task tombstone and receipt; changed request ID fails; historical retry after later schedule change/deletion never mutates; corrupt/colliding child state denies.
- [ ] Extend delete shape with optional scheduleUnlinkApproval; use a versioned digest and existing receipt replay before fresh checks. Refactor internal prepare to avoid recursion and retain standalone behavior. Recompute exact impact in transaction; commit only whole candidate. Existing ACK and old digests unchanged.
- [ ] GREEN targeted and existing suites; inspect child receipt consistency and scan exclusion semantics. Commit.

### Task 3: read boundary and real Emulator
**Files:** formal-preview-http.mjs, server.mjs, formal-write-emulator.mjs, formal-board-transport.mjs; new staged-task-delete-review-http.test.mjs and transport tests.
- [ ] RED: exact POST, verified fixed-room data only, read-only/no receipts, role change discards result, malformed/oversized state, minimal result, exact approval command serialization. Real RTDB race and lost ACK verify no partial delete or duplicate unlink.
- [ ] Implement fixed read route with scope fences and existing snapshot adapter; keep 16 KiB request cap, post-read bounds and actual trusted writer check. No direct browser DB writes.
- [ ] GREEN full authorization with FORMAL_ORIGIN_TASK_DELETE_REVIEW_HTTP_EMULATOR_PASSED. Commit.

### Task 4: existing delete confirmation and regression
**Files:** formal-ui.mjs, existing schedule/task editor helper, fixture, mounted UI spec, formal-browser-emulator.mjs.
- [ ] RED: saved title and affected schedules visible, cancel writes nothing, scope switch discards read, stale review requires reopen, successful delete leaves schedules, uncertain retry exact approval and ID, no private data in error; ordinary deletion still works.
- [ ] Wire existing delete action only, no second form/writer; explicit native confirmation or existing review panel, exact pending command. 
- [ ] GREEN browser plus real Emulator FORMAL_ORIGIN_TASK_DELETE_REVIEW_BROWSER_EMULATOR_PASSED, all full CI and independent review. Keep production NO_GO.

### Task 5: subsequent scope
- [ ] Design knowledge ownership and other dependent records separately from first increment. Preserve recurring/group/copy requirements and eventual migration; never loosen unknown dependency checks simply to unblock deletion.