# Origin unused custom status retirement UI Implementation Plan

> CI-only candidate; do not merge to main or deploy.

**Goal:** Connect the existing authenticated unused-custom rename and removal commands to the existing own-status-settings panel.
**Architecture:** Reuse the same scoped reader, editor controller, settings transport, trusted planner and immutable receipt. The selected exact label and new name determine the command; server rechecks shared use at commit. The browser never assumes the board projection proves a label is unused. Refresh the verified settings list and existing task choice projection after success.
**Tech Stack:** Node ES modules, native HTML controls, node:test, Playwright, isolated Firebase Auth/RTDB Emulator.
**Spec:** docs/superpowers/plans/2026-12-05-origin-status-retirement-api.md

## Global constraints and decisions
- Production NO_GO. No main merge, deployment, Rules, live data, shared task rewrite, forced retirement, identity approval or default settings initialization.
- Use existing selection and individual save buttons, not a modal full-list replacement. Add a labeled 20-unit rename field and a separate delete button; show the exact selected label in native confirmation, and send nothing if cancelled. The selected name and valid current list must still match at dispatch. Both viewer and editor can modify their own unused custom preferences. Five default labels remain protected.
- Keep rename draft separate from append draft, clear on changed selection, and preserve only in memory for the same verified scope during a recheck. Purge input and options synchronously on scope lock; never persist a draft. A historical exact ACK or retry may confirm the operation but must not optimistically alter the list. Verified readback is the source of displayed options and task state choices.
- A generic retirement conflict can mean used, unreviewed, invalid or stale settings. Display that uncertainty accurately; refresh without automatic retry, forced fallback or shared data change. UI does not infer full shared usage from its bounded board.
- Keep existing immutable request ID and historical replay for uncertain responses. Explicit discard requires verified reload. No separate write path or new endpoint.
- #1060 protocol, scope and authorization succeeded, including FORMAL_ORIGIN_STATUS_SETTINGS_RETIREMENT_HTTP_EMULATOR_PASSED in job 145492526133. Other CI jobs still running when checked. #1058 seven and #1059 six jobs passed at initial check.

## Checkpoint
- [x] Check admin connector permission, exact parent hashes and prior CI. Test-first editor extension: node --test test-harness/formal-status-settings-editor.test.mjs RED 8/14 pass, six fail on missing retirement behavior. Implement exact selected-source rename/delete and separate draft; actual node --test test-harness/*.test.mjs GREEN 43/43, zero failures. Node --check on changed editor and test passed. Locally verified editor blob 29b124e5504cea714504e0ca4cda89044b8eea88 and test blob 87bcd8fcdb5ceff0769d27d903916d121e9620d3.
- [x] Wire native controls, confirmation and generic retirement conflict message into existing panel. Extend browser fixture with shared command derivation, not independent server-use logic; add three browser cases for valid rename/delete, cancellation, protected names, task choices, server conflict and scope/draft cleanup.
- [x] Extend real Auth/HTTP/RTDB browser exercise for both roles, require exact immutable ACK/replay and durable receipt, unchanged unrelated data and original synthetic room restoration. The original demo sample lacks status; supply an explicit ordinary status only in the synthetic retirement scenario, restore it afterwards. Required marker FORMAL_ORIGIN_STATUS_SETTINGS_RETIREMENT_BROWSER_EMULATOR_PASSED.
- [ ] Exact candidate full CI, browser rendering and independent review. Local git ls-remote DNS failure (128); npm test failed ENOENT (254) from partial checkout. Only the focused 43 tests and two syntax checks ran locally; no browser or actual integration run on this candidate. No independent reviewer tool available.
- [ ] Next: verify exact CI; investigate shared-used status retirement with explicit whole-room impact review, shared-write authorization, atomic revision-checked updates, history and recurrence/knowledge/legacy safeguards. Do not change production. Remaining imported knowledge, recurrence, settings initialization and operational release gates remain open.
