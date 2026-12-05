# Origin task deletion knowledge effects Implementation Plan

**Goal:** Read-only preflight for both live and historical knowledge effects before extending the reviewed task deletion protocol.
**Architecture:** Extend existing staged-knowledge-lifecycle.mjs; reuse ordinary task provenance, bilateral link checks, bounded traversal, ordered receipt chains, terminal proof and precise residual-reference scan. No second database writer or enabled delete path.
**Tech Stack:** Node ES modules, node:test.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global constraints
- Production NO_GO. Existing task lifecycle, schedule-only v1 confirmation, dependencies, HTTP/UI, rules, live data and main remain unchanged.
- Trusted room scope must be established by the caller; exact plain delete intent and current approved editor/admin role/displayName, positive incrementable revision and proven ordinary task.
- Validate all selected task knowledge lifecycles, including historical tombstones and one possible live bilateral record. Deny orphan/duplicate/reordered activity, malformed chains, cross-task ownership and residual raw ID references (including embedded references). The bounds remain 2 MiB, 100000 nodes, depth 64; temporary maximum 50 knowledge lifecycles per task. The latter is a preflight work bound, not a permanent user-facing deletion limitation; 51+ fails closed pending efficient indexing/retention design.
- Return {status:'reviewed',knowledge:[{id,title,revision}],evidenceDigest} only, or generic forbidden/conflict/unreviewed. No content, private records, receipt or write candidate. The digest binds actor, room, request, task revision and exact current row and historical chains; it is not the final consent token. Actual combined review must also bind complete task/schedule snapshots and versioned effect types.
- Trusted ledger hashes are consistency evidence, not protection against arbitrary server tampering. External/encoded reference proof remains pending.

## Checkpoint
- [x] Existing #1032 candidate 964edf90f1d2ef4a41cf4788e17ecd08d1a19055: CI protocol log job 145038441756 confirmed the 500-history terminal-slot test and actual task planner interoperability test. Full run 47332208317 was still executing.
- [x] Local baseline 31/31. Six new tests RED 31/37 (missing preflight), GREEN 37/37. Two additional boundary/evidence tests pass; final 39/39, no skips. Both modified modules node --check passed. Source blob 712dd42483c722b857b41c485d3480840f7354cd and test blob 076af77626d2132a12b1b4d89342b42d3e7dd42b match tested files. Local partial checkout /tmp/origin-knowledge-task-delete-review-20261204.
- [ ] Full local npm test exit 254 ENOENT package.json. Complete regression and independent review remain required. No task deletion integration or real DB writes performed in this checkpoint.

## Next tasks
- [ ] Optimize multi-chain proof and residual scan to avoid creating an irreversible delete restriction beyond 50 lifecycles. Add tests for combined actual task/schedule/knowledge effects.
- [ ] Define v2 consent/terminal task evidence; preserve proof needed for knowledge replay after the task itself no longer exists. Bind exact validated historical fields only, never globally exclude knowledge ledger. Reuse existing schedule writer and task planner; no duplicate active path. Cover mixed effects, stale/changed data, unknown references, conflicting IDs, lost ACK, corrupted terminal evidence and historical replay after later changes.
- [ ] Wire fixed trusted room transaction and review route only after pure planner verification. Test Emulator atomicity, races, scope revocation, retry and mounted confirmation UI, preserving v1 compatibility. Independent review, migration, backup/restore and production release gates stay closed.
