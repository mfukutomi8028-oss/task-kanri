# Origin selected knowledge editor detail Implementation Plan

> **For agentic workers:** use the test-first workflow and independently review before integration.

**Goal:** Deliver a bounded, authorized, on-demand editor detail for exactly one selected staged task, without activating the mounted editor.
**Architecture:** Reuse the existing strict knowledge effect proof, fixed room reader, HTTP origin/token/scope checks and browser transport. Keep ordinary board collection reads and title-only knowledge rows; add only an opt-in writer capability flag. No new dependencies or database writes.
**Tech Stack:** Node ES modules, node:test, Web Crypto browser transport, existing Firebase Emulator loopback harness.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Constraints
- Production NO_GO. No main merge, production data, Rules, Pages, account enablement or mounted UI changes.
- POST /formal/knowledge-detail only with existing knowledgePreview=true. Exact query {taskKey,expectedTaskRevision}; canonical ordinary staged task and positive incrementable revision. Verify current editor/admin scope before/after fixed room read. Reuse the bounded full room proof on demand, never add parent room read to the ordinary board.
- Return {status:'ok',scope,detail:{taskKey,taskRevision,knowledge:null|{id,revision,values:{title,summary,symptom,action,checkpoint}},actions}}. No unrelated records, private fields, ledger, archive, author or deletion approval. Existing viewer list remains title-only. Malformed/unproven/stale/residual reference cases fail closed. Scope change blocks disclosure.
- Action hints are not write authority. At 500 live receipts advertise only unlink; at 500 room knowledge rows or 50 historical chains with no live row, no create action. These are existing safety bounds applied conservatively to new UI hints; retention/availability solution remains a production gate. The strict proof may refuse editing detail even where a standalone edit would otherwise be possible; review before general rollout.
- Browser readKnowledgeDetail captures query/scope before credentials, checks same current user/view before and after request, exact reply fields and revision/body/actions, returns frozen detail. No persistent cache. Board knowledgePreviewAvailable:true only for opt-in editor/admin with relevant adapters; all other board projections unchanged. A later UI must treat the flag only as availability of preview, not eligibility or authority for individual records.

## Checkpoint
- [x] #1037 candidate 79b4bbd912b12668869ca04c1535abc544695705, run 47341709743, authorization job 145071039927 confirmed both FORMAL_ORIGIN_KNOWLEDGE_MIXED_TRANSACTION_EMULATOR_PASSED and FORMAL_ORIGIN_KNOWLEDGE_MIXED_HTTP_EMULATOR_PASSED; all 10 jobs subsequently success. Earlier #1036 failed run retained.
- [x] Verified local base source hashes against GitHub. Baseline partial suite 92/92. Added eight selected-detail HTTP/browser tests: RED 21/29, eight expected missing-route/missing-reader failures; GREEN 29/29. Final node --experimental-loader ./local-missing-unrelated-imports.mjs --test test-harness/*.test.mjs: 100/100, no failures or skips. Node --check for all six changed files passed. Local workspace /tmp/origin-knowledge-detail-20261204. Full npm test exit 254 ENOENT package.json in partial checkout. Local-only throwing loader for unrelated modules not committed.
- [x] Test coverage: selected proven row, unlink/recreate hint, capacity, default disabled, wrong auth/scope/forged query, stale revision, corrupted proof, private residual references, scope revocation during read, real dispatcher and browser interoperability, capture and freeze, malformed response rejection. No real SDK or mounted UI execution in this local checkout.
- [x] Added actual HTTP Emulator checks for editor/viewer capability marker, title-only ordinary board, viewer/stale detail refusal, selected detail and unchanged snapshot. Expected marker FORMAL_ORIGIN_KNOWLEDGE_DETAIL_HTTP_EMULATOR_PASSED. These checks (including board capability marker) are syntax-checked but not locally executed because the full preview dependencies/SDK are missing. Full CI must verify them; no claim that the marker works end to end yet.
- [x] Verified exact changed blobs: lifecycle 58a332e0c3a3bc38b17bfe1621130315c6aae654; HTTP dispatcher c91959dace5f73957978e7818fdc7f69f2c8c564; transport cdcced6816ef4a31ee0ff65123814d48442d0489; HTTP tests ded5b6c8158ce2afc56be738797da56dae19679a; browser tests cb52e5a0baa9f3d46700837aa14956b8bfd0749b; Emulator scenario f17be287af622633c1454af7c46bb8a057f2542a.
- [ ] Independent reviewer unavailable in current environment, remain pending; full new CI and actual HTTP detail marker required.

## Next gates
- [ ] Verify new candidate full CI and exact HTTP detail marker. Keep prior failure evidence, no safety relaxation.
- [ ] Mount the existing formal UI editor with detail read and exact create/edit/unlink commands, scope-loss clearing, cancellation and retry. Do not expose new controls without preview capability; preserve V1 fallback and title-only viewer board. Mount mixed-delete confirmation with retained schedules/deleted knowledge separately. Add real browser tests including focus/keyboard, stale scope and lost ACK.
- [ ] Resolve provisional bounds, migration/backup/restore, external references, real device validation and independent release review. Production NO_GO.
