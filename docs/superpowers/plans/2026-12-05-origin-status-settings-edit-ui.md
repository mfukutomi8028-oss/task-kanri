# Origin own status settings append and reorder editor Implementation Plan

> CI-only candidate. Do not merge to main or deploy.

**Goal:** Make the existing read-only own-status-settings panel editable for already migrated settings.
**Architecture:** Preserve the existing scoped reader and task status options projection. A small isolated browser editor owns an in-memory draft, ordered baseline and immutable pending command. It uses the existing authenticated writeStatusSettings transport and reloads the verified list after an exact successful ACK, not an optimistic local mutation.
**Tech Stack:** Node ES modules, native labeled HTML controls, node:test, Playwright, existing isolated Firebase Auth/RTDB Emulator.
**Spec:** docs/superpowers/plans/2026-12-05-origin-status-settings-write-api.md

## Scope and decisions
- Production NO_GO. No main merge, deployment, live data, Rules change, identity approval, new routes, new database schema, default-list initialization, status renaming/deletion, shared-task rewriting or recurrence mutation.
- Keep existing collapsed settings section and read-only ordered list. Add a 20-unit name field, add/save, a labeled selection and explicit up/down saves for keyboard/touch. Use existing style classes, textContent and native controls, not a new modal, duplicate writer, full-list replacement or drag-only interaction. Both editor/admin and viewer may edit their own existing list.
- Considered modal/full-list editor (larger scope, accidental replacement) and direct inline append/permutation with individual saved operations (selected). Keep settings read failures independent from board availability. After success, the verified read updates both displayed list and existing task choice projection. No new shared permissions. Missing/malformed/unavailable list cannot start a write.
- Retain only same-scope in-memory draft, selection and pending command during the intentional authority checking state. Immediately purge private input/options and notice from DOM; clear everything for changed UID/room/role/approval, logout, pagehide, disposal, or other terminal lock. A stale ACK cannot prove current success. No storage or automatic retry.
- Match the exact request ID ACK. Initial conflict/invalid-request reloads and allows a user-initiated new action after review; an uncertain ACK or a failed retry keeps the immutable original command. Explicit retry may only resend that command; explicit discard requires confirmation and a verified reload. No optimistic list changes or silent rebasing.
- Review focus: immutable historical replay during a recheck; stale baseline; initial missing settings; malformed ACK; cross-user delayed response; no shared task change or peer option leakage. Added focused and browser tests for these cases.
- #1056 exact candidate all ten jobs passed. #1057 protocol, scope, authorization and Firebase passed; actual FORMAL_ORIGIN_STATUS_SETTINGS_WRITE_HTTP_EMULATOR_PASSED marker verified. Remaining browser/messaging jobs still executing during review. Prior intermittent #1047/#1052 root causes remain unconfirmed.

## Checkpoint
- [x] Check current GitHub admin connector permission, exact CI and real Auth HTTP save marker.
- [x] Test-first editor controller RED 0/8 (missing editor); GREEN 8/8. Existing planner and contract 16/16; combined actual Node run 24/24, zero failures. Node syntax checks of new editor and test both passed. Local hashes cac8b362a6c39c14f21994de676410f1f96f6803 and f7a2055e8a4f65af4772ab40c3ff1ad394fa142c match remote blobs; parent shared contract 5093d2bd5bdf727ce6fb86c4b08cd6f97d6ab848 and planner 2813007495a46427a5d1c5a488fb346407aade85 verified locally.
- [x] Connect controller to existing session/reader, native markup, asset allowlist and fixture. Add four browser fixture cases for append/reorder, choice refresh, viewer, conflict, lost ACK, purge, logout and isolation. Extend real SDK/HTTP/RTDB browser scenario for both roles with exact commit ACK, own settings and receipt readback, unchanged unrelated room data, bounded exact historical replay and restore of original synthetic room. Required marker FORMAL_ORIGIN_STATUS_SETTINGS_EDIT_BROWSER_EMULATOR_PASSED.
- [ ] Full exact candidate CI. Local git ls-remote failed DNS (128); npm test failed ENOENT (254) in partial workspace; no actual browser or Emulator integration run locally. No independent reviewer tool available. Do not equate focused tests with full validation.
- [ ] Next: verify exact CI; investigate legacy rename/delete semantics and shared task/status dependencies before extending edit permissions; unresolved initial settings reconciliation, imported knowledge, recurrence, device and operational cutover gates remain open.
