# Origin staged knowledge edit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Edit a proven staged knowledge record and preserve exact historical creation/edit acknowledgements.
**Architecture:** Extend the existing pure knowledge lifecycle planner with a shared receipt-chain validator, preserving original creation metadata, original create receipt shape/digest and one atomic candidate. No database or UI wiring.
**Tech Stack:** Existing Node ES modules and node:test.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Constraints and review focus
- Production NO_GO. Only proven ordinary nonrecurring staged tasks, active editor/admin membership and verified room scope. No main merge, production data, Rules or Pages change.
- Edit requires exact task and knowledge revisions, bilateral link, original staged creation proof and intact ordered receipt/history chain. Original author and createdAt are immutable; each edit increments both revisions and appends activity with trusted actor.
- Exact retry reconstructs the requested historical row digest using immutable metadata and submitted content, validates the current live row and chain, and returns no mutation candidate. The create digest and receipt shape stay unchanged. Edit receipts add previousRowDigest and authorName; no raw knowledge content in receipts. The chain requires contiguous knowledge revisions, increasing task revisions, ordered unique activity, nondecreasing commit time, and a digest matching the current row. Max 500 receipts per knowledge record and existing bounded JSON room. Historical digests without submitted content are not independently reconstructable.
- Reject imported/unproven rows, corruption, stale/no-op writes, malformed input, unauthorized actors and operation collisions. Unlink remains disabled until separate deletion/reference evidence is reviewed.

## Task 1 checkpoint
- [x] Prior exact module and tests matched remote blobs. Fresh baseline 18/18.
- [x] RED: five added edit/replay cases produced 19/23 passing, four expected failures. Implemented shared chain and edit branch in existing security/staged-knowledge-lifecycle.mjs. GREEN 23/23.
- [x] Additional RED for duplicate/reordered activity: 23/24. Added strict chain order check, GREEN 24/24. Node syntax checks passed. Existing test-harness/staged-knowledge-create.test.mjs extended directly, no duplicate lifecycle module.
- [x] Tested source blob 2c0fee9967c5cbc3d2f377c9b8d25b9ac2a0adf9 and test blob 6f63508c70ab3a1d1884a831c2c3484860b4a864 both match remote created blobs. Local exact partial checkout /tmp/origin-knowledge-edit-20261204.
- [ ] Full local npm test exit 254, ENOENT package.json in partial checkout. Full CI and independent review remain required. Tests are pure candidate checks, not actual database transactions. No automatic authorization of legacy/composite-created tasks.

## CI and next gates
- PR #1022 run 47321975865 all 10 jobs passed. PR #1029 initial run 47323388171 failed authorization (sticky selector disabled timeout) and aggregate; failed-job rerun requested successfully. PR #1030 authorization job 145011690532 passed including sticky rich/basic/layout/deletion lost ACK and task deletion markers, but full run 47324363507 was still in progress. Root cause of prior sticky timeout not established; preserve failed evidence, do not relax checks.
- [ ] Unlink implementation: exact reference exclusion for the target knowledge and proven historical receipts, terminal tombstone and replay proof, no mutation on malformed/private/unknown references. Separate tests for re-creation, loss of acknowledgment, competing updates and later task deletion. Existing task deletion guard stays unchanged.
- [ ] Validate actual staged task creation integration, bounded SDK/Emulator atomic transaction, HTTP/UI, independent review, migration, recovery and production gates. Production NO_GO.
