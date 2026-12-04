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

## Implementation checkpoint: read-only dependent deletion review (2026-12-04 JST)
- [x] Verified #1022 ff65503735bab12b83a088fd36e40387540baf1e run 47294675949 authorization job 144911265335 success; actual FORMAL_ORIGIN_SCHEDULE_TASK_CREATE_HTTP_EMULATOR_PASSED at 08:09:03Z. #1024 a4bcdd506fc23673a22cf644d478a2c8ca23cc16 run 47294919104 authorization job 144912164923 success; actual FORMAL_ORIGIN_SCHEDULE_TASK_CREATE_BROWSER_EMULATOR_PASSED at 08:10:48Z and HTTP marker at 08:10:57Z. Both full regressions were still running. Preserve them.
- [x] Task 1 implementation: reviewStagedTaskDeletion verifies actor/role/displayName/room scope against trusted snapshot, validates exact old delete command, checks bounded JSON, target task revision/title and maps, sorts exact linked schedule IDs, rejects unsupported/recurring/lossy records and child ID conflicts. Reuse existing schedule planner for each explicit unlink and existing task lifecycle planner for deletion on discarded candidate; all existing remaining-reference checks preserved. Return minimal task/schedule rows plus deterministic confirmation binding exact full selected records, scope and request. No mutation, approval acceptance, new API or editor change. Ordinary delete still denies dependent task. Bounds 50 affected schedules, 500 task/schedule map, 100000 JSON nodes, 2 MiB serialized size, depth 64; local processing only, not network allocation or external ref proof. Existing online legacy delete performs child deletion followed by separate cleanup; planned atomic mutation deliberately improves this without silently dropping related knowledge semantics.
- [x] Exact local partial checkout /tmp/origin-dependent-delete-20261204 base task planner 4bab2f505d921435131b310f612afc61976bce41, schedule planner 6f7cdb1db944da868e8f9d6888ecdd963a247fe8, task edit contract a59a767151c4c75fef60140d85354afebedc064b, scope c4b55ae193f42d26b332767e78afdd55b8047926; existing five suite files matched remote hashes. Baseline 53/53, nine new tests RED 0/9 with missing helper, GREEN 62/62, fresh final node --test test-harness/*.test.mjs 62/62 zero failures/skips, node --check passed. Cases include read-only impact, order-stable digest and unrelated changes, same-revision semantic changes, scope, unsupported and private refs, child/parent collisions, limits, standalone and composite creation provenance. Tested source f0cc8ed89c0e4777aedf4d1d8ce9783fb28cfe5c and test e4cdd85b3ea1025e51a73d88af3e32faa56905cb match remote. Test commit 30d4e2f8f8556a8d5917e529efafab32cf56c60d, implementation 27dfc25427294645b6ad4ae8bfed495f21d9e175.
- [ ] Full npm test exit 254 ENOENT package.json in partial checkout; git ls-remote exit 128 could not resolve github.com. No full local CI or independent reviewer available. Keep candidate feature/origin-account-auth-dependent-delete-next separate. Next Task 2: write exact approval tests and integrate prepared candidate into existing task lifecycle writer. Important: validate approved intent only in mutation, read-only review must continue accepting exact original four-field delete shape (reject approval fields). Existing prepare helper currently invokes old plain deletion on candidate; avoid recursion and replace its parent receipt with versioned digest only after confirmation matches. Verify historical replay and room scope binding using actual handler trusted context, child receipt/provenance, revalidate before atomic transaction; no write endpoint until integration gates. Knowledge/recurring/unknown/private references remain blocked, production NO_GO.
