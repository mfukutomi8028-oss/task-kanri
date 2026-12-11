# Firebase-native login Implementation Plan

> **For agentic workers:** Use the approved autonomous execution workflow. Steps use checkbox syntax. This supersedes the old stacked all-API plan; do not merge the old drafts.

**Goal:** Add lightweight Firebase authentication to the existing Ver.683 board with real Rules-based access control and no detectable user-facing slowdown.
**Architecture:** SDK-managed Auth events and one own membership subscription; retain existing direct RTDB listeners and planners. Split only the data and operations that require separate authorization; narrow trusted fallback only after proof and approval.
**Tech Stack:** Existing browser JS/HTML/CSS, Firebase Web SDK 10.12.5, existing Node/RTDB emulator tooling.
**Spec:** docs/superpowers/specs/2026-12-11-firebase-native-login-design.md

## Constraints and review focus

No old API runtime, extra auth polling, new paid runtime, feature rewrites, silent loss of data or access-control downgrade. No actual production access/change or deployment now. Review same-UID refresh, stale callbacks, permission revocation, cached startup/old tab identity, cascading Rules and cross-scope atomicity; each needs a targeted new check. Skip old regression/CI through 2026-12-31 JST.

### Task 1 — shared event-driven account state
- [x] Write test-harness/board-login-session-v1.test.mjs against createBoardLoginSessionV1({auth,database,authSdk,databaseSdk,roomId,onState}), expecting same-UID refresh to produce no new watch or publication, approval/role changes, logout, stale-event rejection, anonymous/email checks, observer errors and input validation.
- [x] Run focused node --test before implementation. Missing-module RED, then placeholder RED 0/7; actual implementation GREEN 7/7 on Node 22.16.0. Syntax checks both files exit 0. Source blob 1f457103d6de9d1d78226f1d0ed5dd573fb1750e, test blob 17c6a8013cfcf6426eb65639a02abc7307d7ab6e. External Firebase SDK calls are test doubles. No browser mount, emulator, actual authorization, offline behavior or latency claim. Direct git clone remains blocked by DNS (exit 128). No independent reviewer tool; reserve release review.
- [x] Keep module unreferenced until the real Rules and startup boundary are ready. No existing product file changed.

### Task 2 — shared/private path and Rules feasibility (next)
- [ ] Trace app.js setupFirebase, room-root transactions (including status/recurrence/mixed delete), ToDo promotion and all other views/bridges; inventory meta.statusesByUser, workflow inbox/reminders and sticky ownership. Specify exact retained shared paths, private paths, cross-boundary operations and canonical owner migration without relying on display name as authority.
- [ ] Create a separate emulator-only rules candidate, not firebase-rules.json or live rules. Deny unauthenticated/anonymous/unverified/unapproved users and cross-room/cross-UID/parent reads. Admin-controlled membership cannot be written by ordinary members. Prove editor/viewer and private-owner permissions plus existing shared transaction behavior and cross-scope operation invariants with synthetic emulator cases. If a root transaction cannot safely coexist with private scope, redesign the existing common mutation at the narrowest boundary; do not simply grant root read/write.
- [ ] Finalize private data path choice and identify any truly necessary trusted operation before wiring real UI. No duplicate per-feature transport.

### Task 3 — actual entry boundary and same-app lifecycle
- [ ] Integrate the observer with the existing startup (index.html, app.js init/setupFirebase and all reachable views), use SDK persistence/login/reset/logout; load board only after approved scope. Remove browser-selected identity as authority and eliminate unauthorized cache/local fallback. Implement one-time startup and full purge/teardown on actual account change, never on stable token events. Test restored session, no protected loading before approval, failed auth, cross-tab logout and no old account data. Reuse prior UI only as a small login panel, no new board.
- [ ] Keep existing realtime reads/writes and rendering; adjust only the data access and actual identity-dependent paths identified in Task 2. Preserve all UI, operations, data and behavior. Validate role-specific UI and direct API denial in the same synthetic app.
- [ ] Reconcile messaging's existing anonymous account/device binding with formal auth. Test unchanged approved personId/history and no identity downgrade or duplicate. Preserve original live modules where not necessary to change.

### Task 4 — migration and release
- [ ] Use existing read-only audit/projection/backup concepts only after validating new target layout. Actual project/Rules and data access separately approved; explicit UID mapping, protected backup and restore drill, no raw records in Git/Chat. Prove no old-client bypass; coordinate cutover and rollback.
- [ ] Perform targeted actual Auth/RTDB Emulator, browser PC/iPhone and performance baseline comparisons before release. Verify same-account token refresh does not remount/reload, no added periodic polling, stable listener counts and no noticeable degradation. Prove safety/atomicity and preserve data. Independent review, then authorized release only.
- [ ] Do not run old-suite regression/Actions during December freeze; indispensable data/security checks cannot be skipped for production. Formal release remains NO_GO.

Current branch starts at main 1704edb0c577dec1f777d4c9830b6f1ff9649424; old drafts retained separately. No live data/rules/billing changes. No operator batch required in this initial checkpoint.
