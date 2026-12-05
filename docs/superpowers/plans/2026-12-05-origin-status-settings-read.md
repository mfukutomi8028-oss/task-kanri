# Origin own UID status settings read Implementation Plan

**Goal:** Retrieve only the formally bound account's own migrated settings; keep status write authority unchanged.
**Architecture:** Reuse the existing formal preview scope and fresh-token fences. The bodyless POST /formal/status-settings reads exactly personal/{uid}/statusSettings and rechecks identity before responding. A single pure status-list contract is shared by legacy migration, server projection and browser transport.
**Tech Stack:** Node ES modules, node:test, isolated Auth/RTDB Emulator and existing formal preview.
**Spec:** docs/superpowers/plans/2026-12-05-origin-status-settings-uid.md

## Constraints and decisions
- Production NO_GO. No main merge, deployment, live data, Rules changes, account approval, preference writes, custom task mutation or UI integration in this checkpoint. The preview route is loopback only; existing board response/read set is unchanged.
- Considered exposing settings in every board read versus a separate bodyless read using existing transport. Selected separate read to preserve existing board failure/visibility semantics, distinguish absent settings (200/null) from malformed or wrong owner (503), and never fall back to internal/meta, client-supplied identifiers or another account.
- Both viewer and editor/admin may retrieve their own preferences, not shared write permission. Scope comes from verified bearer on server, same scope checked again after read. Browser checks verified password account, UID, room, role, pending logout, caller generation and response shape before returning. No persistent cache.
- Preserve exact label contract established by #1050, including max 500 labels, length 20, canonical NFKC and fixed completed label; reuse validation rather than duplicate. The read-only projection returns only statuses, not stored owner or unrelated fields. Existing trusted write and status planner remain unchanged.
- Existing #1047 messaging regression had 151/152 passed, Chromium origin-messaging-record-link.spec.mjs:1000 at width 390 timed out waiting for #modernOriginRoot #sheet .origin-message-link; #1048 messaging job passed. Root cause unresolved; no claim fixed, no unrelated changes, keep as release blocker and reproduce on exact release candidate without retries.

## Checkpoint
- [x] Initial CI: #1046 8 successful; #1047 eight successful primary jobs, messaging and aggregate failed; #1048 seven successful; #1049 four successful; #1050 three successful (protocol and authorization included). Admin connector permission checked.
- [x] New own-projection tests RED 0/5 (missing projection), GREEN 5/5 and prior migration tests 7/7. Local node --check three files successful. Exact local Git blob hashes: contract 6ed4088df5a1b4706478b45a6e8f99adcb4882fa; legacy c1d746e811f00d6de144009508027e067a75f974; focused tests 0bdc2c494330dbe056bdb619ad66f8e8dc982a9c. Prior base legacy e7d88364c0f8120bb746ef9d60297a67d5f9185c and scope c4b55ae193f42d26b332767e78afdd55b8047926 verified.
- [x] Add six dispatcher tests and five transport tests. Extend fixed demo leaf allowlist, static contract asset test, existing persisted migration drill and real Auth/HTTP/RTDB drill for empty, owned, foreign, forged body, suspended and unchanged records. Required marker FORMAL_ORIGIN_STATUS_SETTINGS_HTTP_EMULATOR_PASSED.
- [ ] Run complete protocol, Auth/Emulator and browser CI on exact candidate. Local full checkout DNS failure and npm test exit 254 ENOENT (no package.json); route/transport integration not locally executed. Independent reviewer unavailable; before release obtain independent review.
- [ ] Integrate scoped preference display and custom status transition planner with revision/receipt checks, recurrence guards and normalized completion review. Actual device reconciliation, explicit identity approval, global fallback, rename/delete, imported knowledge, recurring operations and operational cutover remain open.
