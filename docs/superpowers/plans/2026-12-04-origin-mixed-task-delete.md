# Origin reviewed mixed task deletion Implementation Plan

**Goal:** Produce a single trusted candidate deleting one reviewed task and its live staged knowledge while retaining and unlinking its schedules, with exact historical retries.
**Architecture:** Extend the existing task planner, reuse schedule unlink preparation and knowledge preparation/terminal archive. Keep V2 outside the existing public V1 validator and routes. The original task mutation logic is shared through a private implementation; only exact previously validated knowledge reference paths may be excluded by V2. No DB/UI/Rules changes.
**Tech Stack:** Node ES modules, node:test, SHA-256 JSON digests.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global constraints
- Production NO_GO. No main merge, real DB, API, Rules, Pages or accounts changed.
- V1 intents, confirmation, receipts and behavior stay compatible. V2 is internal and limited to ordinary staged tasks with validated knowledge history; no generic dependency exemption.
- reviewStagedTaskDeletionV2(room, plainDeleteIntent, scope, now) returns status or eligible/task/schedules/knowledge/confirmation only. planStagedTaskDeletionV2(room, {...plain,effectsApproval},scope,now) recomputes review in trusted snapshot and returns deny, commit with one candidate, or replayed without candidate. Caller supplies verified room scope and clock, not untrusted request. Consent binds exact task, schedule, knowledge effects, room, actor, role and request.
- Live knowledge deletion ACK/tombstone revision = expectedRevision+2 (knowledge unlink then task deletion); historical-only = expectedRevision+1. V1 unchanged. Archive and parent receipt persisted together in candidate. Parent replay checks schedule receipt digest, archive, selected terminal history and no residual task references. No task or knowledge body in archive.
- Exact validated knowledge paths only; existing V1 historical collection exclusions remain unchanged, not newly validated. Raw embedded ID checks outside those exclusions are conservative, not external/encoded reference proof. Hashes are consistency checks, not arbitrary server tamper protection.
- Provisional limits remain: 50 knowledge lifecycles, 500 live/501 terminal receipts, 500 tasks/schedules/knowledge, <=50 schedules, 2 MiB/100000 nodes/depth 64. Retention, availability and recovery are production gates.

## Checkpoint
- [x] Previous #1032 and #1033 full CI success. #1034 run 47334132804 all ten jobs success for exact previous candidate 97c8f49f523765bff82935be472d6f9bc38dd6f7.
- [x] Local exact source copies: task lifecycle d017ce11d0aafad2273360d9cddb61d0b00032f2 and schedule writer 6f7cdb1db944da868e8f9d6888ecdd963a247fe8 match GitHub; existing knowledge source 9d783bf5d9e150416818a44974f7e7491c0330f2 and tests feb44251821307ef6483bb001cac459d2b93da9f match. Baseline 48/48 includes actual planner interoperability.
- [x] RED: new actual mixed-planner tests 0/6 (missing review). Implement shared schedule preparation, private task planner, exact knowledge path scan and V2 review/commit/replay. First GREEN attempt 5/6 due to test fixture missing knowledgeTombstones; corrected fixture, 6/6. Additional tests cover new schedule after review, knowledge-only delete, missing child schedule receipt. Final node --test test-harness/*.test.mjs in /tmp/origin-knowledge-mixed-delete-20261204: 57/57, no skips. Node syntax check for all three modified/new files passed.
- [x] Exact locally tested remote blobs: task lifecycle 40f04b6c8ca418d7008b454c755616ebddc77017; knowledge lifecycle e2009d4c4ab1abcc53058b73f4b8c491cd56ff56; new mixed deletion tests c9f1ab7c43f37e25d154e432c39f3e9a5b82d877.
- [ ] Full local npm test exit 254 ENOENT package.json in partial checkout; full CI and independent review required. No actual database transaction, HTTP/UI wiring, production deployment or real data deletion. Knowledge historical replay verifies parent receipt/knowledge evidence but does not independently recheck schedule receipt digest or all task references; parent V2 replay does. Review this cross-check requirement, existing historical exemptions, scope/clock binding and V2 acknowledgement revision before wiring. Keep v2 outside public V1 validator until exact server boundary and UI verified.

## Next gates
- [ ] Confirm exact new #1034 candidate CI including all original task/schedule tests. Resolve any failures, independently review and address outstanding evidence/retention/reference concerns.
- [ ] Wire trusted transaction and versioned review/write API with strict scope, positive server clock, exact ACK and error handling, no client authority. Run actual Firebase Emulator race/lost-ACK/rollback tests. Do not expose internal archive or reference paths. Verify backward compatibility.
- [ ] Mount confirmation UI distinguishing retained schedules and deleted knowledge; confirm keyboard/focus, cancel, refreshed review on conflict, no accidental double write. Full regression, recovery, migration and independent production gates remain closed.
