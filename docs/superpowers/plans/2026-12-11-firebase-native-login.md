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

## Task 2 checkpoint — direct RTDB feasibility (2026-12-11 JST)

Baseline 381f9302c07662f99c26ff8f60b512120d7ea45a. Keep actual product modules unchanged and do not bring back the old dedicated API.

### Verified source constraints and minimum changes

| Existing source | Observed access/operation | Native-login direction |
| --- | --- | --- |
| app.js 421-534 | Default app; separate real-time meta/tasks/schedules/knowledge/todos subscriptions | Retain shared subscriptions; use same authenticated App and scope. Move only private reads, split meta/private preferences. |
| app.js 1582-1609 | Record transaction, expected revision check and canonical commit reducer | Keep this operation and UI. Verify direct authorized child transaction. |
| app.js 1614-1645, 10461-10499 | Metadata transaction / metadata plus tasks room transaction | Parent grants cannot bypass administrator-only fields; preserve conflict/atomicity through narrowly scoped mutation. |
| app.js 1101-1170, 1248 onward | ToDo record and collection transactions; owner display label; whole-room ToDo cache | UID-private collection; retain ordering and reducers, map legacy label from approved identity. Collection write rules and deletions not finalized. |
| app.js 1839-1894, 1666 | ToDo promotion commits shared task and private ToDo together through room-root transaction | No root read of others' data. Explore atomic multipath update with server-enforced revisions and explicit relation/replay checks. Do not revert to two writes. |
| app.js 6637, 9800, 10565-10745 | Recurrence, bulk changes, delete review/cleanup use room-root snapshot/transaction | Review each common path and preserve related-record checks. Do not grant root access to make old code work. |
| work-features-v167.js 137-195 | Initializes named app work-features-v167 separately and directly listens to memos, starts, tasks | Reuse board's authenticated app/database instead of another login; preserve memo/starts UI and existing repositories. |
| personal-sticky-store-v659.js 31,59,136,214 | Legacy display-name partition plus local cache; direct onValue/transaction | Use approved UID partition and separate caches; retain editor and existing note save model. |
| origin-messaging-launcher.js 60-68 | Existing messaging may sign in anonymously on board App | Explicit identity reconciliation; do not silently replace approved formal account or device/person bindings. |

Legacy workflow inbox/reminder, notification, local-cache, other view loader and all metadata write/record validation paths still require a complete inventory. No actual Firebase Console Rules or live data inspected. Source rules cannot be assumed deployed. Current proposal: keep five shared collection paths under rooms/{roomId}; own membership at boardAccessV1/{roomId}/{uid}; private collections at boardPrivateV1/{roomId}/{uid}; only explicitly permitted leaf reads. No room-root or full meta read in the feasibility candidate while legacy private nodes still exist. Parent read/write grants cascade and .validate is skipped for deleted data; source: https://firebase.google.com/docs/database/security/core-syntax and https://firebase.google.com/docs/database/security/rules-conditions (checked 2026-12-11). Shared-only parent design is possible only after verifying every descendant and metadata/admin boundary; not selected now.

### Emulator-only Rules feasibility candidate

- New separate config `firebase.native-login-v1.candidate.json` and `security/database.rules.firebase-native-login-v1.candidate.json`. Root default-deny, password provider and verified email, current approved room role from trusted own membership. Only own membership leaf is readable even when missing/suspended so event-driven locking can receive the change; ordinary clients including board admins cannot self-provision or change that leaf. Approved members can read listed shared families and selected meta fields; owner-only private leaves. Deny old private paths, parent reads and unknown paths. Only two non-destructive write paths enabled for the feasibility proof: existing task record edits (editor/admin) and own existing ToDo record edits (any approved role), revision +1, basic identity/record field validation. Creation/deletion, other shared writes, metadata writes, collection transactions, messaging and all other operations remain closed. This is a deliberately incomplete rules probe, NOT a production rules file or complete task schema; it does not validate every historical field, preserve arbitrary field deletions, or enforce cross-record business invariants. Never deploy it or point the existing board at it.
- New `test-harness/firebase-native-login-rules-v1.test.mjs` uses real Rules Unit Testing SDK against fixed loopback 127.0.0.1:9017, demo-task-kanri-native-login only. Four sequential subcases: shared/membership access; private and legacy isolation; direct existing-record transaction, invalid revision/role rejection; atomic multipath shared+own-private update with rollback on stale/cross-owner input and membership suspension. Uses synthetic token claims and fixture data; not actual Auth sign-in. A positive atomic update demonstrates transport/permission feasibility only, not complete promotion or referential integrity. No test substitutes for the real operation.
- Local test-first attempt and post-implementation attempt both exited 1 with ERR_MODULE_NOT_FOUND @firebase/rules-unit-testing; git ls-remote DNS failure exit 128; registry.npmjs.org DNS unavailable. No behavior RED/GREEN or emulator result claimed. Node syntax and JSON parsing/static write-path check passed. Source blobs: rules c5e89c393b02f94e6db112915a769d92923bb9e0, config bf658276e086a5cf758073cb9ebce4b82c1dd05a, test 0522dc28dbe60d267175cece48a2032c8b16f278. No dependency changes or additional server. Independent review pending.
- Required command from a dependency-capable checkout, dedicated demo only: `npx --no-install firebase emulators:exec --only database --project demo-task-kanri-native-login --config firebase.native-login-v1.candidate.json "node --test test-harness/firebase-native-login-rules-v1.test.mjs"`. On Windows use existing node_modules/.bin/firebase.cmd, no automatic npm/browser installation. Requires Java and emulator runtime. Do not run against production. Consolidate this evidence before finalizing data layout or connecting write paths. Next independent work: identify all startup app owners and cache keys, plan actual entry boundary. No full regression/CI dispatch.

Production NO_GO. Main, existing feature files, deployed Rules, live data and billing unchanged.
