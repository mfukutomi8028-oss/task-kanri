# Origin ticket-bound shared status commit API Implementation Plan

> Development-only checkpoint. Do not merge, deploy, create a CI PR or run regression tests.

**Goal:** Expose the reviewed atomic shared-status operation through the isolated authenticated preview using only an opaque review ticket and exact original command.
**Architecture:** Reuse the bounded review store, current-scope inspection, trusted transaction planner and exact committed snapshot/receipt proof. Add a shared wire contract and ticket-bound dispatcher helper. Browser transport remembers the captured command in a WeakMap keyed by the returned frozen review.
**Tech Stack:** Node ES modules, existing loopback formal preview, Firebase Auth/RTDB demo service.
**Spec:** docs/superpowers/plans/2026-12-05-origin-shared-status-review-api.md

## Decisions and constraints
- User requested no regression going forward. Run only new feature's focused cases and syntax checks. Commit with [skip ci], no pull request; no dispatch/rerun and no changes to repo-wide workflows. Production NO_GO.
- POST /formal/shared-status-write requires explicit sharedStatusPreview and formal preview mode; existing exact local origin, bearer and bounded UTF-8 JSON body gate. Envelope is exactly {intent,reviewId}; no raw confirmation digest, actor UID, room ID, affected keys or force field accepted.
- Reuse the actual ticket store, not a second operation ledger. Resolve exact current editor/admin scope, request and ticket before the trusted writer. The writer revalidates verified account, current room, impact proof, complete atomic candidate and durable historical receipts. Reinspect exact scope after dispatch; unknown/malformed response, unexpected count, lost ACK or changed scope is indeterminate.
- Both first write and explicit replay return only status, original requestId and count matching the issued review. Existing private/ordinary routes and their status maps remain unchanged.
- Keep ticket TTL five minutes and existing capacity bounds. An expired, absent or mismatched ticket yields review-unavailable; this does NOT prove a previous attempt failed. Do not issue a new ticket or request ID automatically, including after process restart. Within a live ticket, explicit exact retry can prove historical ACK. After expiry/restart, recovery requires current authoritative board/settings review; no durable ticket lookup implemented. The subsequent UI must distinguish first failure from uncertainty and not automatically reinterpret an uncertain retry conflict as a failed original write.
- Browser uses the exact frozen review object from the same transport instance, same SDK user object and same five scope fields; capture immutable command before any async token work. Require current generation fence on every attempt and after response; one in-flight request per review; no auto retries. Temporary same-account recheck can permit explicit same-ticket replay when scope has been rebound. No localStorage or persisted private state.
- No UI registration in this step. No production data, Rules, main merge, actual deployment, recurrence/knowledge extension, or authority changes.

## Checkpoint
- [x] Confirm connector admin permission and exact parent branch SHA ce8c40ce438eb8067951873abd42b01731931214. Local previous contract/store match remote hashes.
- [x] Write seven focused ticket-bound server helper cases first. Actual node --test test-harness/formal-shared-status-commit.test.mjs RED 0/7 (missing executeFormalSharedStatusCommit), GREEN 7/7, no failures. Syntax check three local new/changed modules. Exact local/remote blobs contract 9cf8d7b140a8c6912897a64a9b27fc24c8d04f85, helper beea66549ffb356e9fdf12a0d1bca57173ae9112, test a1c7358ea29642bf91b1e84543811a414d6dd80f. The tests use the actual review store and an injected trusted transaction boundary, not actual RTDB.
- [x] Connect opt-in HTTP route and server adapter, strict response code mapping, immutable review-bound browser writer and in-flight lock against exact remote parent anchors.
- [ ] Remote-patched transport/dispatcher/server syntax/runtime and real HTTP/Auth/RTDB integration not verified in the partial local workspace. Existing regression intentionally skipped. Independent reviewer unavailable. Do not infer release readiness.
- [ ] Next: connect the settings editor to review/confirmation and explicit commit controls, hide/purge scope-sensitive state on account changes, restore only same-scope uncertain operation, handle expired/unknown outcomes without automatic reissue, and refresh authoritative board/settings after verified acknowledgement. Remaining production gates continue.
