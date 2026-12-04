# Origin staged knowledge unlink Implementation Plan

> **For agentic workers:** implement and independently review each isolated task before any production integration.

**Goal:** Extend the existing staged lifecycle with atomic unlink, terminal proof, and historical retry without resurrecting deleted knowledge.
**Architecture:** Reuse the current pure planner and existing exact input, task and knowledge validation; do not wire DB/UI. One shared ordered receipt chain, with terminal tombstone, precise reference exclusions, and no stored historical content.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Constraints
- No main merge, real DB, permission changes or client route. Production NO_GO.
- Only proven ordinary nonrecurring staged tasks with one canonical bilateral link. Current trusted actor/room authorization on every call. Exact expected revisions. Existing create/edit receipt and digest unchanged.
- Unlink ACK knowledgeRevision = prior +1. Terminal receipt binds prior row digest, complete prior chain hash including activity authors, actor/room/request/revisions. Tombstone records task key, task and knowledge revisions, terminal receipt hash. No raw knowledge text. Immutable creation metadata derived from validated original activity.
- Preserve task, schedules, history and unrelated data. Remove only target row, clear task link, add history, increment task revision. Deny any residual raw knowledge ID substring in keys/values outside specifically validated receipt knowledgeId fields and exact tombstone key. Does not prove external/encoded refs absent. Post-read bounds unchanged. No automatic legacy coercion.
- Replay after unlink: require tombstone and full ordered proof, current task alive, no live target or residual reference. Later re-creation under new ID allowed if link structure valid. Reconstruct historical row digest from original command plus creator/clock. No task deletion with historical knowledge receipts yet.

## Task checkpoint
- [x] Verified prior source and test blob hashes, local baseline 24/24.
- [x] Five new tests RED 26/29 (three expected missing unlink failures), GREEN 29/29.
- [x] Additional test for modified original creation activity author after unlink: RED 29/30. Bind activity authors to chain digest; GREEN 30/30, node --check for both modified files succeeded, no skipped tests.
- [x] Exact tested blobs: security/staged-knowledge-lifecycle.mjs 0754e1532e7d5496afb3da8add5e34c9cd32669d; test-harness/staged-knowledge-create.test.mjs 6230a19a9ea0d2edcbc84f42f5de23c2e5d3b959. Remote blob hashes match local. Existing files directly modified.
- [ ] Full local npm test exit 254 ENOENT package.json (partial checkout). Independent review, CI, actual SDK transaction, mounted UI, backup/restore remain pending. No live DB deletion performed.
- [ ] Review record/receipt limits: inherited max 500 operations per knowledge chain, currently no terminal slot reserved at 500; must resolve before production. Historical receipts in trusted ledger use unkeyed hashes for consistency, not proof against arbitrary server-side tampering. Raw ID reference scanning does not cover encoded/external references.
- [ ] Next: review actual task lifecycle integration and consolidate compatible provenance/receipt validation. Extend reviewed task deletion with exact knowledge terminal evidence and legitimate historical references only. Preserve existing dependency guard until tested. Then fixed trusted endpoint, emulator atomicity/race/lost ACK, mounted UI, migration/recovery and independent review.

Prior PR #1030 run 47324363507 completed success. #1031 run 47326700127 protocol/scope/firebase/authorization succeeded, remaining jobs pending at inspection. Prior #1029 authorization retry succeeded; sticky timeout root cause remains unresolved. All production gates remain closed.

## Follow-up: terminal slot and actual planner integration
- [x] Earlier #1031 and #1032 CI runs 47326700127 and 47327950682 both completed with all 10 jobs successful. Prior candidate remains recorded in Git history.
- [x] Build 500 live knowledge receipts using real knowledge planner (create + 499 edits), reject the next edit, then unlink with terminal receipt 501 and replay without resurrection. RED 30/31 (unlink denied), GREEN 31/31. Separate live and terminal bounds preserve the existing edit cap and do not increase the 2 MiB/100000-node/depth-64 aggregate room bounds; very large rooms may still require a separately reviewed retention/recovery strategy.
- [x] Added real task-planner interoperability test (task creation/status, cross-editor knowledge create/edit/unlink, historical retries, unchanged unrelated data, deletion guard). Syntax check passed; local execution blocked by missing actual task module in partial checkout (ERR_MODULE_NOT_FOUND), full npm test blocked by missing package.json (ENOENT). Full CI must execute it; not yet a verified integration. No real DB writes.
- [x] Exact local/remote blobs: lifecycle c8d79ad561d926a45f9607bbbbe60a09855776b0; knowledge test 29d0507e17cc85c027fae5f6b7525f01f253115d; new planner integration test 2552cdcba743e52a7ae0d931667544978ff3f31c. Existing draft #1032 reused to avoid adding another parallel draft.
- [ ] Verify new CI exact candidate, inspect failures if any, independent review. Extend reviewed task deletion and atomic transaction integration only after proof; no weakening existing deletion guard. External/encoded references, production migration/recovery and real DB/UI gates remain open. Production NO_GO.
