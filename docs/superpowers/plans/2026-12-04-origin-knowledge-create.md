# Origin staged knowledge creation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Produce a single trusted candidate for creating one knowledge record and linking it to an existing proven ordinary staged task.
**Architecture:** Pure planner, existing knowledge structural contract and existing V577 task edit contract; no second database writer or route. Separate create-only increment while prior CI runs remain intact.
**Tech Stack:** ES modules, Node test, Firebase JSON snapshots. No new dependencies.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global Constraints
- Production NO_GO. No main merge, Pages/Rules deployment, account enablement or real data change.
- Existing task mutation, deletion, rules, migration and UI paths remain unchanged. Only ordinary nonrecurring staged task provenance is supported initially; composite creation and legacy data remain blocked.
- Strict existing knowledge intent, record and bilateral link contracts. Current trusted editor/admin UID, roomId, active identity and valid displayName; the caller must independently verify these against actual room scope. No client authority or direct DB write.
- Post-read bounded JSON snapshot/candidate: 2 MiB serialized, 100000 nodes, max depth 64; <=500 tasks and knowledge rows, no create if knowledge already at 500. Exact new ID references anywhere in room deny creation. This does not establish embedded/external reference coverage.

## Task 1: pure create-only planner
**Files:** security/staged-knowledge-lifecycle.mjs; test-harness/staged-knowledge-create.test.mjs.
**Interface:** planStagedKnowledgeLifecycle(room,intent,{uid,roomId,now}) returns deny, commit with one room candidate, or replayed without candidate; ACK fields taskKey,taskRevision,knowledgeId,knowledgeRevision.
- [x] RED: 7 new tests, 5 expected failures against stub, 2 passed deny-only cases. Test trusted metadata and append-only history, unrelated data unchanged, missing/stale/recurring task, existing references, collisions, corrupt replay evidence, unreviewed command and oversized room.
- [x] Implement create using exact task creation receipt and history, verify revision-1 digest when task still at rev1. Existing V577 task edit contract ensures unchanged fields/activity. Knowledge ID is formalKnowledge_ plus SHA256 JSON ["knowledge-create-key-v1",roomId,uid,requestId]; new history ID domain separated. Exact request digest binds room/actor/request/task/revision/content. Receipt stores only identity/revision/clock/digests, no raw content. Replay only while original knowledge rev1 and bilateral link/history remain verifiable; allow later task revision with intact evidence. No historical replay after knowledge edit/unlink yet.
- [x] Extra RED tests: malformed current displayName on replay and falsy malformed recurrence fields; 7/9 passed, both new tests failed. Correct validation and rerun.
- [x] Fresh local node --test test-harness/*.test.mjs in /tmp/origin-knowledge-create-20261204: 18/18 (9 previous +9 new) pass, no skips, node --check both new modules passed. Tests use synthetic task fixture modeled on exact existing task creation receipt/history; full actual lifecycle integration not yet executed. Verified local dependencies: staged-knowledge-contract 8e275947cd9f468761a4f1e6eec1d9deb04e9629, scope c4b55ae193f42d26b332767e78afdd55b8047926, task edit contract a59a767151c4c75fef60140d85354afebedc064b. Final source blob 67453e37ce90b88fa6692672373701a2389b218a and test 18ac311c15fb14c0e618f80178a463bd142e0ea3 match remote created blobs.
- [ ] Full local npm test exit 254 ENOENT package.json in partial checkout. git ls-remote exit 128 DNS unable to resolve github.com. Full CI and independent reviewer outstanding. Do not claim actual database writes or end-to-end test.

## Next gates
- Verify prior #1022 and #1029 full CI exact candidate and ancestry; preserve both runs. Add actual staged task create-to-knowledge test and cover approved admin/editor distinct creator, receipt chain and limits with real fixture. The new strict ordinary proof intentionally differs from old permissive deletion provenance; consolidate compatible validation only after testing both ordinary and composite receipts. The bounded reference scan is specialized for new-ID collisions; evaluate sharing the existing bounded traversal rather than adding a third scanner.
- Implement edit/unlink and versioned historical evidence (create replay must also prove later edit/unlink/tombstone state without repeating a mutation). Require exact current task and knowledge revisions and full-room knowledge reference proof for unlink. Never discard unknown/legacy data.
- Existing task deletion dependency scanner conservatively sees knowledgeWrites receipts as references. Keep it unchanged until precise historical evidence recognition is designed and tested; no task deletion with knowledge enabled.
- After pure lifecycle tests, wire existing trusted transaction handler and fixed route, actual SDK/Emulator race and lost ACK, mounted UI. Later extend reviewed task deletion with knowledge effects. Production remains NO_GO.
