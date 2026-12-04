# Origin knowledge lifecycle and dependent deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore existing Origin knowledge creation/edit/unlink behavior under formal authentication, then allow explicitly reviewed atomic deletion of an eligible task, linked knowledge and schedule links.
**Architecture:** Add one pure trusted knowledge planner; share the current room transaction boundary and provenance/ownership validation. Extend the existing task deletion review with an explicit versioned opt-in only after knowledge provenance and UI support are proven.
**Tech Stack:** ES modules, Node test, existing RTDB Emulator, Playwright, no new dependency.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global Constraints
- Production NO_GO. Separate descendant branch from ef594e6e93854dd720d65203495ee9e27df9478d. Do not interrupt earlier CI. Do not integrate new knowledge changes until the full 50-row screen CI is green.
- No unreviewed deletion, silent normalization/rebase, duplicate writer, new browser DB authority, client actor/room/path, or blanket historical ledger exemption.
- First scope: exactly one canonical reciprocal knowledge record on proven staged standalone task, strict numeric revisions; unresolved legacy/duplicate/dangling/multiple/unknown references denied, pending migration audit.
- 500 tasks/knowledge, 100000 room nodes, 2 MiB serialized JSON, depth 64; 50 linked schedules. Post-read bound only. Existing v1 deletion and historical receipts unchanged.
- Preserve original task/knowledge business semantics and existing schedule retention.

## Review Focus
- Another task points to the same knowledge ID: never delete/edit the shared record.
- Legacy one-way link or multiple reverse records, missing/malformed revision or unknown field: generic conflict without any mutation or private disclosure.
- Lost ACK followed by later edit/unlink or corrupted tombstone/receipt: historical replay only with verified evidence.
- Unrecognized v2 or mixed approval fields: reject before read/write; v1 never authorizes knowledge deletion.
- Concurrent same-revision content edit, new private/unknown reference, changed account/role during review: reject the entire candidate; no partial success.

### Task 1: canonical ownership and creation
**Files:** create security/staged-knowledge-write.mjs and test-harness/staged-knowledge-write.test.mjs; adjust security/staged-task-lifecycle.mjs only if extracting shared provenance/room bound (preserve old behavior).
**Interfaces:** validStagedKnowledgeIntent(intent) -> boolean; planStagedKnowledgeWrite(room,intent,trusted) -> existing action convention deny/commit/replayed with knowledgeId,revision,taskKey,taskRevision and room on commit. Canonical ownership primitive internal to shared module; no API.
- [ ] RED: real staged task fixture, create exact canonical knowledge and reciprocal task link; changed task revision, role/identity, existing/multiple/dangling link, unsafe ID, wrong shape/length, legacy provenance and bound fail closed. Historical same-ID create retry returns same pair, changed payload denies; input unchanged, peer/private preserved.
- [ ] Implement exact create-from-task only, shared scope/provenance/bounded validation, deterministic ID and receipt, task history/revision compatibility. Do not accept update/unlink until implemented.
- [ ] GREEN node --test test-harness/staged-knowledge-write.test.mjs plus existing task lifecycle/composite/delete review/schedule suites. Read back matching blobs.

### Task 2: canonical update and unlink
**Files:** same planner/tests.
- [ ] RED: exact update preserves ownership and task revision, changes only permitted text and knowledge revision; unlink removes only proven knowledge, clears pointer and increments task revision once, tombstone/receipt; mismatch/multiowner/private/unknown reference denies. Later edit/deletion and corruption tests for historical create/update/unlink replay; mixed IDs deny. 
- [ ] Implement with shared ownership primitive and explicit numeric tombstones. Validate historic ledger evidence narrowly, including task-side revision/tombstone proof. No reuse of tombstoned IDs.
- [ ] GREEN all targeted planner tests plus existing delete protocol tests; commit.

### Task 3: trusted knowledge HTTP and native editing
**Files:** security/room-promotion-request-v572.mjs, formal-preview-http.mjs, server.mjs, formal-board-transport.mjs, formal-ui.mjs, existing preview markup/editor, new test-harness/staged-knowledge-http.test.mjs, formal-write-emulator.mjs, fixture, browser specs and formal-browser-emulator.mjs (paths under test-harness/staged-auth-ui-v580/ where applicable).
- [ ] RED exact route/intent/ACK, fixed verified room, no viewer/forged/stale access, board editor metadata only for valid owner, immutable draft and safe cancellation; 16 KiB existing request cap cannot accommodate 4x6000 Japanese characters, so explicitly choose a bounded route-specific UTF-8 size or documented smaller staged UI before enabling; never silently truncate.
- [ ] Reuse handleStagedRoomWrite with existing verified room adapter, one writer; keep ordinary board child reads, no parent reads for list. Exact minimal editable projection and browser transport, existing editor controls (title/summary/symptom/action/checkpoint). No accidental existing feature change.
- [ ] GREEN real SDK/Emulator and actual browser creation/update/unlink, concurrent edit and lost ACK; require new dedicated markers and full CI.

### Task 4: v2 dependent task deletion planner
**Files:** security/staged-task-lifecycle.mjs, shared knowledge planner primitive, new test-harness/staged-task-delete-knowledge.test.mjs.
- [ ] RED: v1 review and deletion deny owned knowledge; v2 minimal complete review includes knowledge title/revision, confirmation binds full records and membership, rejects mismatched ownership, extra refs and changed digest. v2 exact approval removes task+owned knowledge and unlinks schedules in one candidate; private/unknown/recurring/legacy links deny, no partial mutation. Old receipts and new exact replay verify derived child receipt/tombstones after later schedule edit/deletion; corrupted knowledge receipt/tombstone or resurrected ID rejects.
- [ ] Implement reviewVersion:2 exact discriminated schema and impactApproval; v1 unchanged. Reuse knowledge ownership/delete primitive and existing schedule unlink/ordinary task deletion checks. Separate confirmation and receipt domains, explicit v2 child evidence. No raw live references in parent receipt or broad exemptions.
- [ ] GREEN targeted new and existing task/delete/knowledge/schedule suites; commit.

### Task 5: v2 review transport and confirmation UI
**Files:** existing formal-preview-http.mjs, formal-board-transport.mjs, formal-schedule-editor.mjs, formal-ui.mjs, style.css, mounted fixture/spec and actual Emulator scripts.
- [ ] RED: exact v1/v2 discriminated projections and commands, no version mixing; knowledge section with actual saved title and explicit deletion warning, all schedule rows, cancellation, same-scope restore, changed owner/content/digest/scope blocks before write, two reads and immutable retry; both HTTP and browser actual transaction race/lost ACK.
- [ ] Extend existing fixed endpoint and scrollable confirmation (not a second dialog/writer). Keep old v1 path available only for schedule-only contract and explicit supported version. Preserve no knowledge body/private details in confirmation.
- [ ] GREEN actual SDK/Emulator and mounted browser markers plus all full regression; independent review. Main/production remains NO_GO until migration/restore/actual device and dependency audit.

## Current checkpoint
Design and plan only. No new writer, data schema, permission or deletion behavior enabled. Full 50-row dialog candidate still requires CI. Next execute Task 1 after its gate, with test-first local verification and separate branch.

## Checkpoint: predecessor CI integration, timeout investigation and RED tests (2026-12-04 JST)
- [x] #1022 run 47302086933 and #1026 run 47302159392 each completed all ten jobs successfully. Verified #1026 actual authorization log includes reviewed task deletion HTTP and browser success. Non-force expected-SHA advance of #1022 from 8deb94d005267656e4b23df65057ada03af886c0 to exact a999c4f71b1a1449bf285aba23407d245f46c948 (7 expected files), read back branch and PR, closed #1026 unmerged. New #1022 run 47305757095. Main base unchanged, draft/unmerged. 
- [ ] #1027 exact ef594e6e93854dd720d65203495ee9e27df9478d run 47304085533 authorization 144942653633 failure: actual log 09:13:14Z shows formal-browser-emulator.mjs:204, formalEditForm not hidden within 15000 ms, busy true then false. Previous task lifecycle, schedule selection and schedule deletion markers succeeded. Exact failed action was deletion of a previously linked and now unlinked schedule (revision 3, delete expected revision 4 tombstone), after native confirm; not the new 50-row task deletion dialog. Compare prior green #1026 same scenario. Source trace: same scope generation/board fences intentionally discard stale review/ACK, but current log does not distinguish failed review, denied write or lost ACK; auth polling is a hypothesis, not proven. No timeout increase, force click, automatic retry, permission change or product fix.
- [x] Diagnostic branch feature/origin-account-auth-delete-dialog-diagnostics, commit 8c4d89445b2639949d29657653bd3a7c56d45c8f, exact single file formal-browser-emulator.mjs blob 839b326f42657325879191b840e2334b77682a5a, draft diagnostic-only PR #1028. Instrument only failed sequence: bounded path/status/timing, confirmation event, on-failure DOM and synthetic record/revision/tombstone. No raw bearer/body/identity/full-room logging. Same action/timeout/assertions. Do not merge diagnostic PR to main or claim root cause if no reproduction. Current authorization failure blocks #1027 integration. Preserve remaining CI.
- [x] Fresh local partial suites: exact current pure planner d017ce11d0aafad2273360d9cddb61d0b00032f2, /tmp/origin-knowledge-create-20261204 existing six suites 73/73; /tmp/origin-dependent-delete-http-20261204 107/107 (includes reconstructed HTTP/handler subsets with synthetic adapters); /tmp/origin-delete-dialog-integration-20261204 exact editor 96ba8dfe879f157a1e18c0e85b0e1057a36ee664, 56/56. These are overlapping suites, not summed whole-system coverage. Full mounted app/Emulator not available locally. 
- [x] Prepared Task 1 RED tests only on knowledge child branch. test-harness/staged-knowledge-write.test.mjs blob 91edae0915fb505dd67819b1d7c76c96031f817a, commit d8a35690e51776e286a532fad232a2330c36f7b1, exact remote readback. Local node --test test-harness/staged-knowledge-write.test.mjs exited 1, nine expected failures (missing validator/planner, not syntax); node --check passed. Cases: canonical create pair, bounded exact create-only intent, current editor/admin, corrupt or stale provenance, existing forward/reverse/colliding/private references, exact replay and corrupt state, bounds, composite task proof, old v1 deletion fence. Design selects deterministic formalKnowledge_ hash of ['knowledge-create-v1',uid,requestId], preserve title and optional text, trim action (existing legacy creation does so), exact saved author and createdAt, numeric revisions. No knowledge implementation, no new route or write permissions in this increment. Keep RED branch isolated, do not open a CI PR for intentionally incomplete feature. Next: investigate #1028, correct and verify actual failing path before integrating 50-row candidate. Then implement Task 1 GREEN using the existing provenance and room bounds, with exact tested source and no circular dependencies. No production changes.
