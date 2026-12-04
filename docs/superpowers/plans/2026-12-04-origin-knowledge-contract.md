# Origin knowledge contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Establish the exact, read-only knowledge command, record and bilateral-link validation contract before enabling any mutation.
**Architecture:** Add one pure staged contract module using existing scope primitives; legacy migration remains lossless. Separate structural eligibility from authorization, provenance and dependency analysis.
**Tech Stack:** Node ES modules, node:test, existing Firebase JSON model. No new dependencies.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global Constraints
- Production NO_GO; no main merge, live changes, route or UI activation.
- Existing lossless schema classic-lossless-schema-v576.mjs (3e4cb0065b8a3cf94edf50910bd42d46fe45198f) preserves shared/knowledge; audit legacy-room-schema-audit-v574.mjs (6ecf3f28db08a7702af788a741b874beec1d7ac3) inventories dangling refs, not exact bilateral ownership or provenance. Do not reinterpret a compatible imported row as staged-created.
- Initial staged scope: one bilateral link, up to 500 tasks and 500 knowledge rows; preserve all unrelated values. Future writer must also retain 2 MiB/100000 nodes/depth 64 room bounds, authorization, exact full-room dependency checks, tombstones, replay and recovery gates. This contract is not an authorization or full dependency proof.

## Exact contract
- Content values: exactly title,summary,symptom,action,checkpoint, strings; title trimmed nonblank <=120 UTF-16 units; summary/symptom/action <=2000 each, checkpoint <=8192 (40 checklist rows of 200 plus separators). Other content preserved without trimming. Allow tabs/newlines/CR in body, reject other C0/DEL controls and lone surrogate code units; title single line. Limits are provisional staged limits, not truncation rules for legacy data.
- Record: exactly content values plus id,taskId,author,revision,createdAt. IDs match keys; Firebase-safe nonempty key <=768 UTF-8 bytes, no reserved names. Author trimmed nonblank single-line <=64 units; positive safe integer createdAt; positive safe integer revision below MAX_SAFE_INTEGER. Author is display data, never authority.
- Intent create: kind,requestId,taskKey,expectedTaskRevision,values. Edit: same plus knowledgeId,expectedKnowledgeRevision. Unlink: same as edit without values. RequestId uses existing safeKey. All revisions positive and incrementable. No extra actor, path, room or approval fields. New writer is not yet wired.
- Inspect link: room.shared.tasks required plain map, shared.knowledge optional plain map. Missing forward/reverse link field equivalent to empty only for association inspection, never for record validation. Deny malformed link types/keys, more than 500 rows per map, dangling forward/reverse, duplicate reverse or another task sharing the same knowledge key, invalid selected canonical row. Return only {status:'unlinked'}, {status:'linked',knowledgeId}, or {status:'unreviewed'}. Do not return body or authority; later caller must check full room references to both keys and staged receipt provenance.

## Review Focus
- Unknown fields and malformed values must not be silently normalized.
- Forward-only, reverse-only, mismatch and duplicate/shared references fail closed.
- Imported compatible rows are structurally linked, not proven owned by authenticated staged operation.
- Oversize maps, unsafe keys and malformed link types are unreviewed.
- Read-only inspection preserves all inputs and exposes no knowledge body or other records.

### Task 1: pure contract and tests
**Files:** create security/staged-knowledge-contract.mjs and test-harness/staged-knowledge-contract.test.mjs.
**Interfaces:** validStagedKnowledgeValues(values)->boolean; validStagedKnowledgeRecord(row,knowledgeId,taskKey)->boolean; validStagedKnowledgeIntent(intent)->boolean; inspectStagedKnowledgeLink(room,taskKey)->minimal status above.
- [ ] Write RED tests for exact valid create/edit/unlink; extra authority, unknown fields, invalid revisions, keys, content boundaries, unsafe characters; valid selected row, mismatched ID/taskId, invalid author/time/revision; both unlinked and bilateral linked, missing/dangling/mismatched/duplicate/cross-task/malformed/oversize links; unchanged input and minimal output.
- [ ] Run node --test test-harness/staged-knowledge-contract.test.mjs; confirm RED.
- [ ] Implement only pure contract, reusing record, own, safeKey in staged-personal-write-scope.mjs. No DB writer, route, new dependency or schema migration.
- [ ] Run node --test and node --check for new files and full regression where available. Commit verified exact files, inspect remote blobs.
- [ ] Next plan: trusted knowledge mutation receipts, provenance, replay, atomic candidate and bounded reference checks. Do not enable task deletion with knowledge until lifecycle and reviewed mixed effects are independently validated.

## Implementation checkpoint (2026-12-04 JST)
- [x] Reviewed migration and schema audit: shared knowledge is preserved losslessly; the inventory checks missing targets but does not establish reciprocal association or staged creation provenance.
- [x] Implemented four pure structural validation functions, with no mutation, authorization decision, route or UI connection. Local Node 22.16.0 RED: 3/9 pass, six expected missing behavior failures against stub. GREEN: 9/9 pass, no skips; node --check passed for both files. Existing scope dependency blob c4b55ae193f42d26b332767e78afdd55b8047926 matched remote. Tested module 8e275947cd9f468761a4f1e6eec1d9deb04e9629 and test 9589743cf06776e45bc6f0a2a623f330e7e5a43f both match created remote blobs.
- [ ] Full checkout unavailable: git ls-remote exit 128, DNS could not resolve github.com. Full regression and independent review remain gates. Existing protocol runner discovers *.test.mjs automatically. Do not treat structural eligibility as ownership authority or as a proof of all dependencies. Next: define and test trusted knowledge lifecycle planner, full room bounds, provenance and exact historical receipts; keep task deletion with knowledge denied until reviewed integration. No production changes.
