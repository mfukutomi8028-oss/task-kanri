# Origin long-history availability Implementation Plan

**Goal:** Remove the arbitrary 50-knowledge-lifecycle limit that can prevent otherwise valid task deletion and subsequent knowledge creation, without discarding any historical receipts or weakening dependency verification.
**Architecture:** Reuse the existing pure lifecycle and deletion planners. Index selected knowledge receipts and task activity once per bounded snapshot, then check historical raw ID references together in one bounded traversal of the original room; retain the separate live-row removal check. Preserve canonical digest, exact-path exemptions, per-chain and room safety bounds, V1/V2 contracts, and all persisted schemas.
**Tech Stack:** Node ES modules, node:test, existing staged Firebase Emulator and browser CI.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global constraints
- Production NO_GO. No main merge, production data, deployment, Rules, HTTP/UI or authentication behavior change.
- Never ignore an old knowledge chain, cross-task receipt collision, malformed record or unexpected raw ID reference. Each historical ID retains its own exact allowed paths; embedded IDs in keys/values or a valid current knowledge body still block deletion.
- Preserve original digest/receipt encoding, tombstones, historical retries and order-independent proof. No retention deletion, compaction or data migration in this checkpoint.
- Existing 500 live/501 terminal receipts per knowledge, 500 live knowledge rows, 2 MiB/100000 nodes/depth 64 room bounds remain. They still require separate availability/recovery assessment; these post-read bounds are not a network allocation limit or proof of external/encoded references.

## Checkpoint
- [x] Prior candidate bb3ba36df4e27d48244032854312af3176bf45c2, run 47352307058: all ten jobs success. Authorization job 145107767123 exact merge 997bd34 emitted FORMAL_ORIGIN_TASK_DELETE_DIALOG_BROWSER_EMULATOR_PASSED, FORMAL_ORIGIN_MIXED_TASK_DELETE_BROWSER_EMULATOR_PASSED and FORMAL_ORIGIN_KNOWLEDGE_EDITOR_BROWSER_EMULATOR_PASSED.
- [x] Reproduced former fixed 50-chain refusal: 64 historical cycles cannot obtain review and 60 completed cycles plus a live record cannot obtain mixed task deletion review. RED 0/2 with expected conflict vs reviewed/eligible. Indexed evidence and batched historical reference check, removed fixed count restriction and aligned detail creation hint. GREEN 2/2. Existing room/chain limits unchanged.
- [x] Extended tests cover 64 historical cycles and new live creation, oldest/latest receipt tamper, missing tombstone, cross-task collision, extra fields, embedded raw IDs in keys/values, historical reference in a fully valid live row, order independence. Actual task/schedule/knowledge planner integration: 60 historical cycles plus one live record, atomic task deletion and schedule retention, 61 terminal records, exact parent/oldest create/unlink replay, corrupted oldest receipt denied. Prior 50-cycle evidence digest pinned against the actual old module; identical before/after. Local microbenchmark (ten reviews of the same 50-cycle synthetic fixture): old 56.34ms vs new 6.63ms per review, illustrative only, not a production SLA.
- [x] Partial checkout final command node --experimental-loader ./local-missing-unrelated-imports.mjs --test test-harness/*.test.mjs: 132/132, 0 fail/skip. Node syntax check all three changed modules/tests success. Full npm test exit 254 ENOENT package.json due partial checkout. Local-only throwing loader not committed. No actual SDK/Emulator/browser execution in this checkpoint locally.
- [x] Exact base blobs match GitHub. Changed tested blobs: lifecycle 1893c4ece654c518e032c5ddfc3be055fe7f5781; knowledge tests edf6f7ea97a505442e789c89de5c1206d5e47a78; mixed planner tests 423201a67da1a7ec650ee9854018f4be52bbb166. Local workspace /tmp/origin-knowledge-long-history-20261204.
- [ ] Exact new candidate full CI, independent review (no reviewer subagent available in current environment). Do not relax existing safeguards.

## Next gates
- [ ] Verify full CI of this candidate. Review remaining capacity limits and terminal-write headroom: per-chain, room, archived history, linked schedules, opaque/legacy/external references. Define operational monitoring and bounded recovery/retention without loss of durable retry evidence.
- [ ] Test synthetic backup/restore and migration/recovery with exact historical receipts and reference checks. Review failure paths, independent review, PC/iPhone acceptance and release readiness. Production NO_GO.
