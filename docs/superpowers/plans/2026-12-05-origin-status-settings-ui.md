# Origin own status settings display Implementation Plan

**Goal:** Connect the read-only UID status-settings endpoint to the isolated formal account preview without expanding task mutation authority.
**Architecture:** Keep the private preference read independent from the board read. A small generation-fenced reader handles loading, missing, ready, unavailable and hidden states using the existing canonical list validator. The existing account UI clears the reader on every authority change and renders the exact ordered labels with textContent in a collapsed native details section.
**Tech Stack:** Node ES modules, node:test, Playwright, existing isolated Auth/RTDB Emulator.
**Spec:** docs/superpowers/plans/2026-12-05-origin-status-settings-read.md

## Global constraints and decisions
- Production NO_GO; no main merge, deployment, real data, Rules changes, preference writes or custom status mutation. The existing status select and shared mutation permissions remain unchanged.
- Selected a separate collapsible reference section instead of changing the existing task status editor: it keeps missing or failed preferences from disabling the board and avoids silently offering unreviewed custom mutations. Editor and viewer may see their own list. Missing settings are not synthesized from another owner or legacy fallback.
- Invalidate each in-flight preference read on every session publication, private-state purge, pagehide and disposal through existing hooks. The newest generation must be current before any result is published. The controller retains no list and no persistent cache. Render labels only as text, clear private DOM synchronously and reuse the reviewed list contract.
- Keep #1047 Chromium width-390 related-record timeout on release recheck list despite #1048/#1049/#1050 messaging success. Root cause has not been established.

## Checkpoint
- [x] Initial fresh CI: #1046, #1048, #1049 regression workflows completed successfully (10/10); #1050 seven successful jobs; #1051 four successful jobs, including authorization and firebase. #1051 authorization job 145205348652 logs contain FORMAL_ORIGIN_STATUS_SETTINGS_HTTP_EMULATOR_PASSED. Connector admin permission checked.
- [x] New reader tests first, RED 0/7 missing reader assertion; GREEN 7/7; combined focused reader, migration and own-projection tests 19/19. Node --check new reader and unit test passed. Exact locally tested blobs b4e3f46611204d75f412ceda24bce1194726dca7 and 3a60702a9ab4cad135adb21efed4fb1ce9e33649; prior validator 6ed4088df5a1b4706478b45a6e8f99adcb4882fa verified.
- [x] Wire read-only section, session clearing and independent reload to existing UI; register only the new local static module. Add three full preview browser cases and actual Auth SDK/HTTP/RTDB browser fixture read with exact original settings restoration. New marker FORMAL_ORIGIN_STATUS_SETTINGS_BROWSER_EMULATOR_PASSED.
- [ ] Execute full protocol, Auth/Emulator and browser CI on candidate. Local Chromium loopback navigation returned ERR_BLOCKED_BY_ADMINISTRATOR; full git ls-remote failed DNS; npm test exit 254 ENOENT (partial checkout). The full UI integration has not executed locally. Independent review unavailable.
- [ ] Next: design and test trusted custom-status transition planner with exact allowed labels, completion and reopen semantics, fresh revisions/receipts, role and recurrence guards. Only then connect writable options. Device reconciliation, explicit identity approvals, global fallback, rename/delete, imported knowledge, full recurring operations and operational cutover remain open.
