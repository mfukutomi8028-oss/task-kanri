# Native task deletion authority — implementation decision plan

> **For agentic workers:** Use the existing scoped planners and focused new tests. Implement only after the schema decision below is approved. No broad parent grants or production changes.

**Goal:** Restore existing single-task, bulk and recurring deletion behavior under Firebase-native login without incomplete cleanup, data loss, extra authentication polling or a dedicated server.

**Architecture:** Prefer a narrowly scoped, server-enforced reverse index for relationship families that cannot be enumerated by an existing authoritative key. Keep the existing shared records and UI. A delete must commit the task, its necessary cleanup, revision witnesses and permanent fence in one atomic operation.

**Tech stack:** Existing Firebase Auth/RTDB SDK, candidate Rules, Node test harness and existing Classic/Origin common writer.

**Spec:** docs/superpowers/specs/2026-12-11-firebase-native-login-design.md

**Status:** Owner directed continuation after the architecture proposal on 2026-12-14 JST; selective reverse-index development approved within the feature branch. No production cutover, live migration, new server, paid service or broader task graph write grant authorized. Actual writer and Rules adoption remain proof-gated.

## Evidence and decision boundary

Baseline: 5f93a22575f64cf9c0b5f5245d02e41f1a310fcb. Operator log task-delete-index-output.txt (SHA-256 659f73d48aaadb840b2708d95377aee8d07dca327e52e51ae0c88f64da637dad) reports 7/7 TAP pass, 0 failed/skipped/cancelled/todo, exit 0. This includes six subtests and their parent, not seven independent security guarantees. The synthetic schedule backlink proof validates omitted-link denial, atomic unlink and preservation, stale revisions and permission denial. It does NOT prove the actual candidate schema, all task relationships or real client writers. Candidate Rules cdf9b4c5e97b31c7659519ccacc61bcae310e887 still deny task deletion; workflowSharedV1 .write remains false.

| Approach | Assessment |
| --- | --- |
| A. Selective reverse index + existing direct SDK | Recommended to investigate first. No additional server, ordinary record edits unchanged, additional small writes only on reference creation/removal. Requires complete initial index, all reference-changing paths and rigorous Rules validation. |
| B. Narrow trusted command | Fallback if A cannot maintain complete relationships or acceptable complexity. Existing synthetic shared-commit proof is not a real graph command. Requires explicit approval of backend scope, runtime, cost and authorization. |
| C. Client scans then unguarded atomic update, broad room access, or replacing hard delete with archive | Rejected. Incomplete concurrent reference set, privacy exposure, or an unapproved change of behavior. |

Do not add a global mutation counter, a second task database, per-edit network round trips or new subscriptions. No production data inspection, migration or deployment in this phase. Maintain the 2026-12-31 JST regression/CI policy.

## Actual reference inventory at baseline

| Family | Existing record/path | Existing owner(s) and implications |
| --- | --- | --- |
| Schedule | schedules/{id}.relatedTaskId | app.js transactionRecord/persistSchedule (1790/7114), persistTaskWithScheduleLink (11190), copyScheduleOccurrences (6674), board-schedule-batch-v1.mjs, board-schedule-delete-v1.mjs, board-schedule-series-delete-v1.mjs. Many-to-one; index required. All single/batch/create-from-schedule and single/series delete routes must maintain the same edge atomically. Existing schedule series receipts/manifests/fences must survive. |
| Knowledge | tasks/{id}.knowledgeId and knowledge/{id}.taskId | board-knowledge-link-v1.mjs commitFormalKnowledgeDelete and creation planner; app.js createKnowledgeFromTask/persistFormalKnowledgeDelete. Existing reciprocal link validation can be reused **only after** proving initial one-to-one completeness and delete-time reciprocal/fence conditions. Do not add a redundant index merely to mirror this existing link. |
| Start date | taskStarts/{taskId} | workspace-start-date-v548.js, app.js transactionRecord, task creation/start and promotion. Key already identifies task. Check exact old revision/absence in deletion and require no live orphan. No extra index required if all creation paths enforce target existence after commit. |
| Recurrence | tasks/{id}.recurringParentId, nextRecurringTaskId, recurrenceRule.seriesId | app.js nextRecurringChild/applyTaskDraft/commitTaskDraft, recurrence-series-v354.js captureRecurringDelete/planRecurringDelete. Series ID is grouping metadata, not always a currently live task ID. Need separate authoritative series membership and chain checks (including incoming links and generated children); do not infer membership by title. Existing "one" semantics may create next occurrence; "following"/"all" must not regenerate removed occurrences. |
| Dependencies and relations | workflowSharedV1/dependencies/{from}/{to}, relations/{from}/{to} | board-workflow-scope-v1.mjs writeGraph, workflow-core-v150.js. Dependencies directional; incoming dependencies need authoritative reverse lookup. Relations are maintained symmetrically by canonical client, including legacy reverse-only edges; this must be proved at Rules boundary before using symmetry as complete evidence. Existing cycle checks cannot be replaced by a client-only claim. |
| Archive and duplicate | workflowSharedV1/archives/{taskId}, duplicates/{source}.targetId; tasks/{id}.duplicateOf | board-workflow-scope-v1.mjs writeArchive, workspace-duplicate-atomic-v544.js, workspace-duplicate-cleanup-v546.js. Archive key and duplicate source directly addressable. Duplicate target is an incoming relation; retain protection on both ends. Current task schema has no ordinary duplicateOf write contract. Merge remains separate graph-wide operation. |
| Private workflow | boardPrivateV1/{roomId}/{uid}/workflowV1/reminders/{taskId}, inbox/{eventId}.taskId | board-workflow-scope-v1.mjs, workspace-reminder-v541.js, board-notification-delivery-v1.mjs. Keep UID isolation; no cross-owner scans or deletes from shared task command. Verify owner-only stale reminder handling and historical inbox behavior separately, preserving legitimate history. Do not silently classify every private reference as disposable. |
| Historical references | task/knowledge/schedule deletion fences, batch/legacy series receipts, todoPromotions, message record links | board-knowledge-link-v1.mjs, board-schedule-series-delete-v1.mjs, app.js scoped promotion, workspace-messaging-record-links.js. These are not automatically live foreign keys. Preserve audit/replay history. Verify deleted-task link rendering and message record references with the existing approved messaging boundary; no new backend. |

Legacy migration source: workflowV148.dependencies/relations and workflowV152.archives/duplicates map into workflowSharedV1 via security/native-login-migration-reconcile-v1.mjs. Private reminders/inbox are moved separately. Existing native-login-room-readiness-v1.mjs checks schedule targets, task chains, reciprocal knowledge links, start dates, and selected fences; it does not yet establish all graph/series index completeness.

## Proposed scoped data contract (not selected for production)

- New room-local, shared metadata namespace taskRefsV1/{taskId}/schedules/{scheduleId}: true. No task text, title, private owner data or second record copy. Extend only for unbounded incoming edge types after proofs; use reciprocal/known-key paths when possible.
- Proposed taskDeletionV1/{taskId}: immutable fence bound to exact old task revision and authenticated actor, with an operation identity/receipt design to be proved. Deny ID reuse. Reuse existing knowledge/schedule fence conventions rather than overwrite historical records.
- For series: a separate membership/receipt shape may be necessary. Derive it from actual canonical recurrence generation and deletion; do not commit a new schema for it before proof.
- Initial index must be constructed from a complete authoritative room backup before cutover and checked in both directions, with no unknown/missing/extraneous edges. Audit and restore all new namespaces. Deny old writers that cannot maintain them. No migration script should alter live data automatically.
- Rules, not UI state, enforce presence of new backlinks, absence of old ones and existence of the final target. Deletion must prove the required bucket is empty after the proposed write, preserve schedule contents except allowed fields (link, revision, updater/timestamp), reject incomplete/stale writes and retain other scopes. Existing synthetic proof has a deliberately minimal schedule schema and is NOT enough to prove real field preservation.
- Ordinary content changes with unchanged reference do not require extra client reads/writes. Use existing listeners and one atomic update for actual relationship changes. Confirm after server acknowledgement; do not replace current subscribed state or treat missing target as successful receipt. Measure write size/time and actual board responsiveness before release.

## Implementation sequence after approval

### 1. Real schedule index and migration contract
Files: existing board-schedule-batch-v1.mjs, board-schedule-delete-v1.mjs, board-schedule-series-delete-v1.mjs, app.js schedule transaction/create paths, security/native-login-room-readiness-v1.mjs and existing migration review/reconcile/backup modules; candidate Rules and one focused actual-Rules harness.
- [ ] Test initial complete index from synthetic legacy fixtures and reject missing, extra, wrong-room and malformed edges; round-trip backup/restore.
- [ ] Test each actual schedule writer against proposed isolated candidate predicates: linked independent leaf creation, linked batch/copy, create task from schedule, single/series deletion, unlinked and unchanged-link edits. Deny any omitted/forged edge, parent clear and mixed invalid patch. Verify receipts/legacy series preserved and full readback.
- [ ] Adopt a single canonical atomic index maintenance helper if the above proves feasible; integrate directly into the existing writers, not a parallel store. Keep deleteTaskV134 blocked until all other required families are covered.
- [ ] Verify only focused new scenarios, record exact blobs and actual Emulator evidence; skip old-suite regression/CI per current policy.

### 2. Single-task graph cleanup contract
Files: task-delete-v134.js existing captureScopedDeleteBase/prepareScopedDelete, board-knowledge-link-v1.mjs, workspace-start-date-v548.js, board-workflow-scope-v1.mjs, candidate Rules and focused harness.
- [ ] Prove knowledge reciprocal completeness and simultaneous task/knowledge deletion with existing knowledgeDeletionV1 semantics; start-date revision and absence check; archive exact cleanup; no incoming/outgoing dependency or duplicate use; symmetric relation cleanup or an authoritative inverse edge where needed.
- [ ] Cover concurrent reference insertion, stale related revision, invalid old index, role/revocation, task ID reuse, missing receipt and unrelated-record preservation. Require one atomic root multi-path update, no broad grant.
- [ ] Adapt prepareScopedDelete to emit the proven scoped commit shape, retaining existing confirmation/fingerprint rules. Route app.js deleteTaskV134 and canonical bulk callers only after full authoritative proof. Do not expose a subset of deletable tasks as final behavior without agreement.

### 3. Recurrence and workflow graph
Files: recurrence-series-v354.js, app.js applyTaskDraft/commitRecurringDelete and shared bulk command, board-workflow-scope-v1.mjs, workspace-duplicate-atomic-v544.js and existing migration helpers.
- [ ] Prove exact membership, existing recurrence chain and new-child generation, one/following/all semantics, stale/missing/concurrent members, legacy root absent and repeated deletion. Prove dependency/relationship writes and duplicate protections/merge separately. Preserve exact canonical recurrence behavior; reject unsupported histories for manual review rather than discard them.
- [ ] If complete authoritative graph cannot be expressed safely or becomes unmaintainable, stop and compare the narrow trusted-operation fallback. Do not loosen Rules or use a client-only scan.
- [ ] Integrate Classic/Origin via existing commands; run focused real-browser, authorization and concurrent mutation tests on synthetic data.

### 4. Release gates
- [ ] Real data inventory and encrypted backup/restore rehearsal under approved local procedure; no raw records in GitHub/chat.
- [ ] Private reminder/inbox and messaging record-link semantics, identity reconciliation and old-client cutover.
- [ ] Measured ordinary operation latency and write volume, PC/mobile behavior, independent review and explicit release authorization.

## Review focus

1. Existing schedules created from a task or a schedule-created task, including copied and historical series, must never escape the index.
2. A failed deletion cannot clear a related schedule, delete a knowledge row or mark a receipt independently of the task.
3. A live task ID cannot be recreated after deletion or be targeted by a concurrent linked write.
4. Legacy asymmetric relations, missing reciprocal knowledge or a missing series root must not be silently repaired or lost.
5. Another UID's reminders, inbox or private receipts must never be exposed/modified by a shared deletion.

**Decision:** develop approach A on the feature branch, subject to actual migration/Rules/performance proof. Keep fallback B and all production operations unapproved. The next runtime adoption remains proof-gated.

## 2026-12-14 checkpoint — schedule index initial inventory and real-schema probe

- Implemented security/native-login-schedule-task-refs-v1.mjs with exact initial forward/backlink generation and staged equality check. Seven new unit tests: RED 0/7 pass (missing exports), GREEN 7/7 pass on Node v22.16.0, zero skipped. Exact uploaded hashes match locally tested source 3af8d1459b4d45346dd454c6eafbb8cbacad8de6 and unit file 48d6beb673a629d928308e806ba80c18f542fd8a.
- Integrated this check into existing migration reconcile, preflight, local legacy-series preparation and stage/restore review. Existing preparation command produces the additional taskRefsV1 only when nonempty; initial taskRefsV1/taskDeletionV1 occupancy rejected, original task and schedule records preserved, backup difference report includes taskRefsMismatch and task-deletion fence differences. Existing linked reconciliation fixture updated to include the required new destination. Two new migration/CLI integration tests authored, not executed here (full checkout not accessible to local runtime). Actual migration/export/restore not performed.
- Added candidate-derived isolated probe test-harness/firebase-native-schedule-task-refs-probe-v1.test.mjs (b3ec43b45af543f592f240c5073a105d74d2e570). Conjoins actual candidate schedule write rules with final valid backlink and old backlink release conditions, adds exact index-leaf grant using existing editor authorization. Test-only update adapter exercises actual batch, start-date/linked-task, independent and native/legacy series delete writers. Direct SDK single creation and unchanged-link editing, exact root readback, forged/omitted edges and unauthorized operations included. No runtime writer adoption, candidate Rules modification, parent read/write grant, or task deletion authorization. Probe node --check passed; actual node --test stopped at ERR_MODULE_NOT_FOUND @firebase/rules-unit-testing, so Rules compilation and integration are unverified here. Test adapter is not production code.
- One focused operator command: npm run test:native-login:schedule-task-refs. Runs 7 new unit cases, two new migration review cases, and new actual candidate-derived emulator proof. No older suite or CI, browser install, live data or deployment. After actual pass, replace the test adapter with a canonical production maintenance helper, convert only linked independent creation to atomic multi-location update and integrate existing reference-changing writers; maintain ordinary unchanged-link leaf editing and current task-delete gate. No approval of new backend. Independent review outstanding.


## 2026-12-14 checkpoint — adopt schedule backlinks in the native candidate

- Operator schedule-task-refs-output.txt: seven inventory unit cases, two migration/restore cases and seven reported actual-schema proof tests (six subtests plus parent) passed, zero failures/skips, exit 0. This proves the exact isolated candidate-derived predicates with a test-only writer adapter. No real data was used.
- Adopt the tested predicates into security/database.rules.firebase-native-login-v1.candidate.json: the schedule write condition enforces the final matching backlink and old backlink removal; the taskRefsV1 grant applies only to exact schedule edges and existing authorized editor roles. All other Rules, including task deletion denial, remain unchanged. Initial complete index and positive revisions remain mandatory cutover conditions. No live Rules deployment.
- Extend canonical board-schedule-batch-v1.mjs with scheduleTaskRefPatch(roomId,scheduleId,previousTaskId,nextTaskId) and use it for batch creation and schedule single/series deletion. In app.js use one multi-path update for linked independent creation, retaining normal exact-leaf CAS for unchanged-link editing and unlinked creation. Start-date persistence's existing classic-script writer adds the one validated backlink when creating a task from a schedule; no extra reads, listeners or server. No write to another task or private scope. Do not use the old test-only update adapter.
- Local Node v22.16.0: reconstructed exact baseline app/batch blobs, new helper/batch assertions RED 0/2 then GREEN 2/2; new app atomic-write/collision/retirement assertions RED 0/2 then GREEN 2/2. App syntax passed; uploaded exact app/batch/unit hashes matched. Other writer edits and existing fixture updates are source-only and not executed locally. No old-suite regression or CI. Actual candidate proof and linked browser scenario updated to exercise the new writers and verify the persisted index; no actual emulator/browser execution after adoption yet. Existing test fixtures and expectations affected by backlink paths have been adjusted, but no full-suite compatibility claim.
- Next: npm run test:native-login:schedule-task-refs-write in the operator's isolated demo environment. This runs two new helper/batch cases, two focused app cases, the direct candidate Rules proof and the actual linked browser write check. Preserve task-deletion gate pending all graph families, task/knowledge/start/receipt checks, recurrence, workflow, migration/restore and performance. Independent code review remains outstanding. No main merge, billing, actual migration, production data or release. Release remains NO_GO.


## 2026-12-14 checkpoint — schedule runtime accepted; core task-deletion proof

- Operator schedule-task-refs-write-output.txt (SHA-256 95ad3f6ba555d4cc5a8770159bb3a125895acbbff4dd9f42fcbd96295d7c60f3): 2/2 helper/batch, 2/2 actual app cases, 7/7 adopted candidate RTDB suite (six subtests and parent), 1/1 real Classic/Origin linked creation browser case. Zero failed/skipped/cancelled/todo, both emulator commands exit 0. Acceptance applies to the focused schedule backlink changes at 846fda6a4812813cd9aef5dfc1a852f11c4bd620; no repeat requested.
- Re-examined task-delete-v134.js canonical captureScopedDeleteBase/prepareScopedDelete, existing knowledgeDeletionV1 reciprocal authorization, schedule write and content-preservation validators, taskStarts exact-key revision checks, and native-login-room-readiness-v1.mjs initial knowledge correspondence. Reuse current deletion planner and scheduleTaskRefPatch rather than a second production deletion implementation.
- Added test-harness/firebase-native-task-delete-core-probe-v1.test.mjs (ea5559bfb058a1ec07959000e4479983c9a85073): demo-only actual candidate-derived proof for task + linked schedule unlink + reciprocal knowledge removal + keyed start removal, with immutable task and existing knowledge deletion witnesses. Tests use the canonical planner with a test-only patch adapter; compare exact whole-root readbacks, including other room and private fixture data. Cases include ordinary no-link task, omitted leaves, stale task/schedule/knowledge/start revisions, newly arriving schedule link, schedule content and series identity preservation, replay/ID reuse, unauthorized actors and deliberately excluded shared graph cases.
- The isolated proof restricts the added delete branch to room-a and excludes rooms containing workflowSharedV1 or targets with recurrence/duplicate fields. It does NOT establish incoming recurrence/duplicate reference completeness, archive/relationship cleanup or full graph authorization. A client-side planner rejection is not server authority. Do not deploy these derived Rules or expose partial task deletion. The existing candidate and application remain unchanged; real migration/deployment remains prohibited. Future task-deletion fences also need complete initial namespace, migration and restore contract review.
- Node v22.16.0 node --check passed for the exact new uploaded probe blob. Local node --test attempt on the initial proof stopped on ERR_MODULE_NOT_FOUND @firebase/rules-unit-testing before running assertions; final proof is not emulator-tested here. Independent reviewer unavailable. No regression/CI run. Next: npm run test:native-login:task-delete-core-probe, then address the remaining authoritative graph/series coverage before enabling any task-delete route. Release NO_GO.
