# Origin durable capacity boundary Implementation Plan

**Goal:** Correct a reproduced false refusal of reviewed mixed task deletion near the existing room byte limit.
**Architecture:** Measure the projected replacement of the live task by its compact archive, not a nonexistent persistent state containing both. Preserve all source and intermediate snapshot validation, proof, authorization and the final parent validation including delete receipt and tombstone.
**Tech Stack:** Node ES modules, node:test, staged Firebase Emulator CI.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global constraints
- Production NO_GO; no main merge, production database, Rules, HTTP/UI or deployment changes.
- Existing hard room bounds of 2097152 UTF-8 JSON bytes, 100000 nodes and depth 64 remain unchanged. Do not permit an oversized durable snapshot. Preserve the per-chain and live row bounds, all existing dependency and historical proof checks, and the exact V1/V2 confirmation/receipt formats.
- No new retention, compaction, automatic deletion, migration, or headroom reservation policy in this checkpoint. Unlink intermediate growth, the 1 MB individual-task validation limit, other writers' growth, operational warning and recovery policy still need a separate bounded design.

## Checkpoint
- [x] Read current draft #1037 head d7b63d4c3f919687d56af0da26b9880fc8f0e76a and verified write permission (admin). Prior run 47359146889 protocol/scope/firebase passed; browser (4) passed at final inspection. Authorization job 145131726151 failed at formal-browser-emulator.mjs:221:60 after the existing schedule-relation marker, before the new knowledge flows: locator '#formalTaskFromScheduleAssignee' not found within 15000ms on second opening of the existing composite task editor. Previous candidate's full CI succeeded; latest diff touches only knowledge planner and its tests/docs, not the composite editor. This does NOT establish the failure as unrelated or flaky. Root cause and reproduction remain open; preserve failure logs, retry/diagnose exact candidate when available. No UI change or timeout increase in this checkpoint.
- [x] Local exact base hashes: knowledge planner 1893c4ece654c518e032c5ddfc3be055fe7f5781 and mixed tests 423201a67da1a7ec650ee9854018f4be52bbb166; task planner 8496432d6278fc9fc385cb98cb4c809883b3c410. Baseline partial suite 132/132.
- [x] Reproduced historical-only false refusal: actual synthetic planner state source 4709 bytes, final durable state 5153 bytes, artificial simultaneous task/archive snapshot 5832 bytes before padding. Source padded to 2096552 bytes (limit minus 600) leaves sufficient final space but not space for the double-counted history. RED 2/3: eligible expected, unreviewed returned; oversized-source and genuinely oversized-result tests already passed. Corrected the archive precheck to measure the task replacement projection; parent still validates the actual final receipt/tombstone-bearing candidate.
- [x] GREEN 3/3: commit/replay and exact original knowledge unlink replay at the legitimate boundary; rejection of 2097153-byte source and bounded source whose durable result exceeds limit. No unrelated private/internal changes or source mutation.
- [x] Fresh local command node --experimental-loader ./local-missing-unrelated-imports.mjs --test test-harness/*.test.mjs: 135/135, no fail or skip. Node --check both changed files passed. Full npm test exit 254 ENOENT package.json in partial checkout; existing local-only throwing loader for unrelated missing dependencies not committed. No local full SDK/Emulator/browser execution or independent reviewer available.
- [x] Verified locally tested hashes: security/staged-knowledge-lifecycle.mjs 387e2bb968a3d99e60d5404c3d33e87f56fab38a; test-harness/staged-mixed-task-delete.test.mjs ab60fbf217bd60f7b9ee5c477fc033c1cf714e35. Created remote blobs match. Workspace /tmp/origin-knowledge-capacity-20261204.

## Next gates
- [ ] Preserve active previous CI. Verify the exact new candidate in full CI and investigate the prior composite-task browser failure; do not infer release readiness from local tests.
- [ ] Design room-wide early capacity reporting and write headroom across all writers, including terminal unlink and atomic mixed deletion; cover node/depth and per-task bounds as well as bytes. Retention or recovery must preserve durable historical evidence and never silently discard records or bypass proof. External/encoded/legacy reference limits remain.
- [ ] Synthetic backup/restore and migration validation, independent review, PC/iPhone acceptance and release readiness. Production NO_GO.
