# Origin custom status editor connection Implementation Plan

> CI-only candidate. Do not merge to main or deploy.

**Goal:** Connect reviewed custom status transitions to the existing formal account preview editor, without expanding deletion, knowledge or recurrence capabilities.
**Architecture:** Extend the existing server projection with an explicit custom source hint. Reuse the canonical label policy and scoped settings reader. Keep built-in deletion eligibility distinct. Use the existing status select, immutable mutation command, receipt and authorization fences.
**Tech Stack:** Node ES modules, node:test, Playwright, existing synthetic Auth/RTDB Emulator.
**Spec:** docs/superpowers/plans/2026-12-05-origin-custom-status-transition.md and docs/superpowers/plans/2026-12-05-origin-ack-recheck-replay.md

## Constraints and design decisions
- Production NO_GO. No main merge, deployment, Rules, live data, actual identity approvals, settings writes, rename/delete, recurrence mutation or new endpoint.
- #1054 authorization passed including FORMAL_ORIGIN_STICKY_MOVE_RECHECK_REPLAY_PASSED; exact #1053 authorization and custom HTTP save marker passed. Full regressions still in progress at initial review. The old #1052 intermittent timeouts are not declared fixed.
- Preserve exact default statuses and their order; append only valid labels from the currently scoped verified own settings. A reviewed custom current source appears first when necessary, but cannot be selected as a new destination merely because it occurs on another shared task. Never infer settings from peers or legacy fallback. A normalized no-op or alias of a fixed status is not a valid destination.
- Separate customLifecycleStatus from lifecycleStatus and readOnlyStatus. The server shares the ordinary/recurrence/contradictory completion guard with the existing status planner; the existing default-only projection call remains compatible. Unsupported custom sources remain read-only. The browser rejects contradictory metadata. No new permission follows from a projection hint.
- Keep existing delete and knowledge gates fixed-state only. Keep title/body editing and create-from-schedule options unchanged. A removed/missing/malformed settings list disables unreviewed custom destinations; default destinations remain available. On authority checking, clear private options from DOM and preserve only same-scope in-memory draft via existing session fences. Revalidate source revision, original state and current list before a new status command. Historical uncertain commands retain exact ID and payload, even if settings change. Trusted transaction remains final authority.
- Considered changing all board status/creation/deletion paths simultaneously (rejected for scope), and reusing the isolated existing selector with separate source metadata (selected). Display names as literal text, not HTML.

## Checkpoint
- [x] Initial CI checked: #1053 seven successful jobs; #1054 three successful, including authorization; forced sticky replay, composite creation, custom HTTP mutation pass markers verified. Admin connector permission checked.
- [x] Test-first local status-option contract RED 0/6 then GREEN 6/6. Existing exact display contract tests 4/4; combined 10/10. Node --check helper and new test passed. Exact base hashes e9cedeb1fe943b13a70fb353d173c2330293ac80 and 70407053a94ac022c14a332bbf8da07dfe674c88; existing test 85a62c0e255cfae7a4ab57daacbb6820c19b9b42. New locally verified blobs 511da0bd4484747df6b8db977c0070bd613ac2f8 and ee6f43750d61f42573001c91136cbf9c89bdc135.
- [x] Integrate projection, existing editor and scoped choice clearing. Update expected migration projections, add HTTP projection checks, fixture browser tests for own choices, custom source completion, removed choices and account isolation, and real Auth/HTTP/RTDB browser scenario with durable revision/completion checks and exact historical replay. New marker FORMAL_ORIGIN_CUSTOM_STATUS_BROWSER_EMULATOR_PASSED.
- [ ] Execute full protocol, authorization/Emulator and browser CI on exact candidate. Local git ls-remote failed DNS; npm test exit 254 ENOENT (partial workspace lacks package.json). Local verification limited to helper/contract tests, not the complete integration. Independent reviewer unavailable.
- [ ] Next: check exact CI; review failures without weakening existing assertions. Then design safe owner-scoped setting edits, separate destructive rename/delete decisions and legacy reconciliation. Remaining imported knowledge, recurrence, message-link timeout and operational cutover gates stay open.
