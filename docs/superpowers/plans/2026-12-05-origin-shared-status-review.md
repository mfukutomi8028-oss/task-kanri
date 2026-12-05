# Origin shared-used status impact review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare a read-only, internal review of the exact affected shared task set before a used custom status is renamed or retired.
**Architecture:** Reuse the private retirement review, existing nonrecurrence and task edit validators, and bounded room scan. Return a deterministic confirmation bound to the trusted scope, exact command and canonical current room snapshot. Do not expose a write path.
**Tech Stack:** Node ES modules, node:test, bounded synthetic room model.
**Spec:** docs/superpowers/plans/2026-12-05-origin-status-retirement-ui.md

## Global constraints
- CI-only draft; Production NO_GO; no main merge, deployment, actual data, Rules, permissions, endpoint or UI changes.
- Existing private status API remains unchanged and denies used statuses. No auto-completion, partial migration, force, peer settings mutation or recurrence/knowledge updates.
- Compare three approaches: blind Classic bulk replacement (unsafe), individual changes followed by private retirement (partial updates possible), server-reviewed atomic bulk operation (selected design). This checkpoint only reviews; future writer must recompute the same review inside a trusted room transaction and reject stale confirmation.
- Scope comes from the trusted boundary. Only current approved editor/admin may review. Exact source and new status; deletion requires explicit non-completed existing own or default replacement. Keep history and unrelated fields; unknown references block rather than cascade. Peer lists remain unchanged and may later reintroduce a former label; this is not a global status schema migration.
- Initially limit to 50 affected ordinary tasks, not the displayed 500 rows. Check the full bounded collection, normalized aliases and other whole-string/key references. Recurring/incoming-linked, invalid revision, contradictory completion, knowledge-linked/archived/tombstoned or incompatible activity shapes block all. Unknown encoded/external references remain unproven.
- Confirmation binds entire canonical room JSON, roomId, uid and exact command; conservative invalidation even on unrelated room changes is an intentional initial design choice. No raw room or digest exposed to client. No authorization lease or proof of persistence.

## Review focus
- Recheck changed role, approval, baseline and any task/reference after review.
- New matching task beyond row 500, normalized alias, and shared extension references.
- Contradictory completion metadata, recurrence links, knowledge references, tombstones, malformed collections.
- Protected defaults, implicit/complete replacement, foreign choice and forged fields.
- Deterministic canonical JSON key order and exact operation/scope binding; no input mutation.

## Task 1: Read-only review
- [x] Add failing behavior cases in test-harness/staged-shared-status-review.test.mjs.
- [x] Run node --test test-harness/staged-shared-status-review.test.mjs: RED 0/10 pass, all ten fail with missing shared status review.
- [x] Implement reviewStagedSharedStatusRetirement(room,intent,trusted) and verifyStagedSharedStatusReview(room,intent,trusted,confirmation) in security/staged-shared-status-review.mjs. Return only aggregate and exact internal task ID/revision pairs on ready; blocked results never return identifiers or confirmation.
- [x] Actual node --test test-harness/*.test.mjs in partial workspace: GREEN 53/53, including 10 new cases and 43 existing status cases. Node --check both changed modules passed. Verified exact recurrence guard 0312ce5efc481304261ae24f6926d04cdf7bce2b and task edit validator a59a767151c4c75fef60140d85354afebedc064b against parent; existing status dependencies and tests copied with exact hashes. New tested source 1526dbb71661b699a39e58a5ee5a0306e9d5dc36 and test 38381b04fefa798ba6f96400ff79d6d128cb45ec.
- [x] GitHub admin permission and prior CI checked. #1058 all ten jobs passed, #1059 eight, #1060 six, #1061 three (scope/protocol/authorization) at recheck, remaining running. #1061 authorization job 145494430028 contains FORMAL_ORIGIN_STATUS_SETTINGS_RETIREMENT_BROWSER_EMULATOR_PASSED.
- [ ] Full candidate CI and independent review. Local git ls-remote failed DNS (128); npm test in partial checkout failed ENOENT (254). No independent reviewer tool available. Full browser or emulator integration not run on new candidate. No actual mutation tested here.

## Next checkpoint
Implement a separate trusted atomic candidate based on exact current review. Reuse normal task lifecycle mutation rules, preserve history and completion metadata, re-evaluate current authority and capacity, ensure all-or-nothing receipt and historical retry. No client exposure until exact candidate verified. Review strict whole-room invalidation, affected bound, knowledge/recurrence/legacy constraints and actual emulator behavior before release. Other login migration and cutover gates remain open.
