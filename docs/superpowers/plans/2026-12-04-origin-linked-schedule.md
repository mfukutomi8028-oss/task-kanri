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

## Implementation checkpoint: relation-aware trusted planner (2026-12-04 JST)
- [x] Task 1 partial completion: add optional exact relation {taskId,expectedTaskRevision} to existing create/update only. Omission preserves link, explicit empty/null unlinks, valid target is a same-room own task row with matching ID (if present), nonempty bounded title and canonical revision. Only association-dependent operations need the bounded task map (500 entries). Nonrecurring linked records with unknown fields or missing/invalid target remain read-only. Existing standalone edit behavior preserved; deletion predicate still standalone only. Neither task nor private data modified. Linked task deletion still uses the existing conservative dependency scan, but fresh cross-planner integration test remains outstanding.
- [x] Distinguish relation-only mutation from no-change and record related-task change in activity. Preserve v1/v2 receipt hash arrays and no-relation overlap digest exactly; relation-bearing commands use v3 receipt and v2 overlap domain binding target ID/revision. Existing historical replay evaluated before new-command prerequisites. Same-ID changed relation denied. No second writer, no UI/HTTP connection or production/Rules change.
- [x] Exact local base planner 26c842e30bf43527cb4ed7e52b098b8acf7067a7, scope c4b55ae193f42d26b332767e78afdd55b8047926, prior test d3ef90ad5c76ae4614f68d00b5701ecbbe8b424c. New eight-case relation test (seven feature cases plus literal independent v1/v2 receipt compatibility): RED 17/24 pass, seven expected feature failures; GREEN 24/24. Reconstructed exact existing selection/overlap test 12eee2aa5a9bc56e7c890b0bfdd2bce2096201e2; fresh node --test test-harness/*.test.mjs in partial checkout 34/34, zero failures/skips; node --check planner success. Local final blobs and remote readback agree: planner 6f7cdb1db944da868e8f9d6888ecdd963a247fe8, new test a787a8b0775172d72a0e8685d9c558a26671af94. Test commit 701ce7f841e09da7de3f07d59eae259fd5127cf5; implementation 8f4a523ae5ece6328db3fc0c6d7907d3aef35c07.
- [ ] Full npm test failed ENOENT package.json exit 254; fresh git ls-remote DNS failure exit 128. No full local repo; existing projection/task lifecycle suites, direct linked task delete interaction, actual HTTP/Emulator/Playwright and independent reviewer are still pending. Do not represent Task 1 as fully gated. Next add real cross-planner linked-task-delete assertion and connect scoped review and projection (Task 2): detect explicit relation or existing linked target, read bounded shared.tasks only as necessary, pass tasks to existing review; board projection already has rawTasks. Keep exact actor fencing. Existing client still cannot select or edit linked schedules. Preserve both existing CI runs (PR #1022 47281376010, #1023 47279803539). Candidate separate from original PR. Production NO_GO.

## Implementation checkpoint: scoped relation HTTP and projection (2026-12-04 JST)
- [x] Prior full CI verified: PR #1022 at 19fd79e6561491f10f94c1607d958670de719116 run 47281376010 and diagnostic PR #1023 at 9c8b8592a126984c3aff6971192bea95ff1703d0 run 47279803539 both completed 10/10 successful jobs, including authorization, browser 4 and final regression. Original intermittent failures not root-caused.
- [x] Extend existing formal-preview-http.mjs schedule-review to read fixed verified room shared/tasks only for explicit relation command or update of an already-linked schedule. Ordinary independent review uses same reads as before. Pass rawTasks already obtained during board read to projectStagedScheduleEditor; no additional board reads. Existing authorization fences before/after reads, exact input validation, minimal response, writer revalidation and standalone-only deletion remain unchanged. Current browser draft accepts only previous exact metadata shape, so linked rows remain visible but not editable until Task 3. No new route, server writer, Rules or production app change.
- [x] Six new relation HTTP tests (test-harness/staged-schedule-relation-http.test.mjs blob 6a876ec6e5269e77728cdbc89ac8219707889b94) RED 1/6 pass, 5 expected failures; GREEN 6/6. Three projection tests (staged-schedule-relation-projection.test.mjs blob 838817d1e534898e5bf1bca4f19f1a90e6711c28) RED 2/3 pass, 1 expected failure; GREEN 3/3. Fresh node --test test-harness/*.test.mjs in partial checkout 49/49 zero failures/skips; node --check local excerpt passed. Real full planner blob 6f7cdb1db944da868e8f9d6888ecdd963a247fe8 and scope c4b55ae193f42d26b332767e78afdd55b8047926 match. Local HTTP tests exercise reconstructed actual schedule-review and board projection source, synthetic data adapters, and guarded empty-collection stubs for unrelated task lifecycle/todo/sticky logic, not full server/CSP/SDK. Both tested new file hashes read back exactly. Remote actual dispatcher blob 996455b94d4cd38ecc28880f5a387c36b67eaefe; source edits match local reviewed anchors, no full-module byte-match claim. Full npm test exit 254 ENOENT package.json, fresh git ls-remote DNS exit 128. Independent reviewer unavailable.
- [x] Real synthetic formal-write-emulator.mjs scenario added: task creation, unauthorized/forged/missing relation review, no review mutation, intervening task revision invalidates review/write, fresh linked create, exact viewer/editor projection, real cross-planner linked task and schedule delete refusals, historical receipt replay after target task changes, update preserving link, explicit unlink, both records deleted through trusted writers, private/peer data unchanged, fixture restoration in finally. This scenario has not been executed locally; must see FORMAL_ORIGIN_SCHEDULE_RELATION_HTTP_EMULATOR_PASSED in authorization job. Full protocol automatically discovers *.test.mjs via run-protocol.mjs. Keep existing integration tests unchanged.
- [ ] Fast-forward draft #1022 from exact verified green base only after source and ancestry readback; run actual protocol/authorization/browser regression. No production merge or deployment. Next Task 3: relation-aware transport/editor, preserve existing relation and safe selection, explicit unlink, stale revision/conflict recovery, no linked deletion, same-ID replay, synthetic Playwright/Emulator cases. Consider close diagnostic PR only after verifying merged diagnostic ancestry and completed CI. All production gates remain NO_GO.
