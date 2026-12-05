# Origin production Admin service adapter — runtime-neutral checkpoint

> **Status: isolated code candidate only. Production NO_GO.** No Functions deployment, billing change, production credentials, live Firebase access or Rules changes were made.

## Goal

Prepare a production-capable Firebase Admin service adapter and trusted shared-status entry points without selecting or deploying a billable hosting runtime.

## Implemented

### Firebase Admin room service

Added `security/firebase-admin-room-service-v1.mjs`.

- Accepts an already initialized Admin SDK app, Auth instance and Realtime Database instance. It does not initialize credentials or read a service-account file.
- Requires an exact non-demo project ID and HTTPS database URL matching the same Admin app.
- Rejects `demo-*` project IDs, localhost/.local and IP-literal URLs (including IPv4/IPv6 loopback), mismatched app instances and either Firebase Emulator environment variable.
- Exposes the existing trusted service contract: revoked-token verification, task ID generation, trusted time, approved identity binding lookup, server-side room read and atomic room-root transaction.
- Restricts all room paths to validated `roomsV2/{roomId}` keys. It does not read or write the legacy `rooms/{roomId}` path.
- Duplicate display names, unapproved identities and suspended identity records fail closed.

### Production-only shared-status service entry points

Added two trusted server-only entry points to `security/room-promotion-request-v572.mjs`:

- `handleProductionRoomSharedStatusReviewV1`
- `handleProductionRoomSharedStatusRetirementV1`

They reuse the existing verified password/email identity checks, full-room review, atomic planner, transaction proof and exact historical receipt logic. They reject demo project IDs. The original demo entry points retain their explicit demo-project gate and behavior.

These are service functions, not HTTP endpoints. No browser can invoke them directly.

### Focused test command

Added `test:admin:room-service:v1` to run:
- `test-harness/firebase-admin-room-service-v1.test.mjs`
- `test-harness/staged-shared-status-service.test.mjs`
- `test-harness/room-shared-status-http-v1.test.mjs`
- `test-harness/origin-production-shared-status-transport-v1.test.mjs`
- `test-harness/room-shared-status-http-v1.test.mjs`

The tests cover project/emulator guards, same-app binding, identity approval and duplicate-name rejection, `roomsV2` path confinement, atomic transaction behavior, and separation between demo and production handler entry points.

**The tests were not executed** under the current regression freeze. No GitHub Actions run was started.

### Runtime-neutral HTTP boundary

Added `security/room-shared-status-http-v1.mjs` with two exact POST routes:
- `/api/v1/shared-status/review`
- `/api/v1/shared-status/retire`

The handler accepts a Node request/response pair so a future host can wrap it without moving authorization or transaction logic. It requires an explicit HTTPS Origin allowlist, validates CORS preflight, accepts only bearer-authenticated JSON POST requests, enforces a 128 KiB streaming body limit, rejects extra envelope fields, and returns no-store responses. The review projection omits all task IDs and revisions; write ACKs require the exact request ID and affected count. Exceptions after a write are returned as indeterminate with same-request-ID retry guidance.

Added `test-harness/room-shared-status-http-v1.test.mjs` for the route contract, CORS, minimal projection, invalid envelopes, body limits and uncertain write ACKs. The focused test command now includes the HTTP boundary.

### Browser transport contract

Added `origin-production-shared-status-transport-v1.mjs`, a browser-safe client transport that:
- Requires an injected HTTPS API origin and the exact room ID; rejects localhost/.local and IP-literal endpoints. It accepts either the bound session object or its explicit `status:'bound'` wrapper.
- Uses the current Firebase Auth user and `getIdTokenResult`; requires non-anonymous password sign-in with `email_verified === true`.
- Checks the verified UID against the active editor/admin scope before and after each asynchronous step.
- Snapshots and bounds the command before token retrieval, sends bearer-only JSON with `credentials: omit`, `cache: no-store` and redirects disabled.
- Accepts only minimal review projections and exact write acknowledgements. A response lost after dispatch or a changed account is treated as indeterminate and retains the same request ID for an explicit retry.

Added `test-harness/origin-production-shared-status-transport-v1.test.mjs` for command snapshotting, claims, scope fencing, exact response projection and uncertain writes. The focused command now includes this file.

The browser transport is not imported by `app.js` or the emulator UI. The production API origin is not configured, and no public UI or live Auth flow was changed.

## Deliberately not implemented

- No Firebase Functions dependency, Hosting dependency or new paid runtime.
- No hosting-runtime listener/wrapper, production Origin values, production route registration or deployment. The route contract is implemented but remains unexecuted and unregistered.
- No live Admin SDK initialization, service account, secret, token, production project lookup or database read.
- No Firebase Rules change, data migration, backup, deployment or main merge.
- No public Origin app / Classic app integration. The current main branch still uses the legacy `rooms/{roomId}` path and browser-selected user key.

## Why the release remains blocked

The Admin adapter and trusted handler are only the server-side foundation. The public app still needs a coordinated verified-Auth migration to `roomsV2`, a production HTTP runtime, restrictive production Rules, approved UID mapping, independent recoverable backups and a rollback/cutover procedure.

A standalone shared-status endpoint must not be released while the rest of the board continues to write through the legacy unauthenticated room path.

## Next no-cost engineering step

Implement the hosting-runtime wrapper and deployment-neutral browser transport, then stage a complete authenticated board read/write migration. The HTTP contract is ready for that wrapper, but the exact production Origin and hosting configuration remain unprovided.

Keep the runtime adapter injectable. Bind it to Cloud Functions or another production host only after the user explicitly approves any billing-plan change and hosting costs.

## Verification record

- Files created/updated: Admin adapter, service boundary tests, package test script, trusted request handler exports and this plan.
- Test command available: `npm run test:admin:room-service:v1`.
- Execution status: not run.
- Production / emulator / live data: no connection made by this checkpoint.
- Release decision: NO_GO.

## Authenticated board read foundation (2026-12-05)

Reused the isolated preview's existing board and private status-settings projection in `security/formal-board-read-v1.mjs`. The preview delegates to the same implementation; public app.js and legacy paths remain unchanged. The browser status-label helper re-exports the shared status projection without duplicating it.

The production Admin adapter now exposes a scoped leaf-read method. The trusted request handler derives room membership and UID from verified password/email Auth and server-owned approval, constructs only reviewed shared and own-private leaf paths, and repeats identity inspection before returning protected records. The path fence independently rejects other rooms, other users, parent/internal paths and unreviewed collections.

The host-neutral HTTP handler accepts three read routes only with explicit trusted `enableBoardReads: true`: `/api/v1/board/access`, `/api/v1/board/read` and `/api/v1/board/status-settings`. Their request body contains only roomId; browser-supplied UID, role and paths are rejected. No route is registered or enabled in production.

Local targeted path-fence test: 3 passed (new component only). The full read integration test file is prepared but not executed because the repository cannot be cloned into the local execution environment (GitHub DNS resolution failed). No regression/Actions or production access. Run `npm run test:production:board-read:v1` at the later approved verification gate. Read projection reuse and write operation coverage still require an integrated candidate review; the board is not ready for cutover.

## Authenticated browser board-read transport (2026-12-05)

The existing production transport module `origin-production-shared-status-transport-v1.mjs` now exposes `readAccess`, `readBoard`, and `readStatusSettings`, in addition to its existing shared-status review/write methods and compatible UI adapter names. It reuses the same HTTPS request and token-validation machinery rather than introducing a parallel login mechanism.

- Access bootstrap binds the existing session controller's verified bearer credential to the configured room and current Firebase Auth user. Only the room ID is sent in read request bodies.
- Board and personal settings reads accept viewer, editor, and admin sessions, while shared-status review/write still explicitly require editor/admin authority.
- The browser validates the exact response envelope, active identity/role, reviewed collection names, record field shapes and collection limits. Unexpected fields, duplicate IDs, mismatched private scope and invalid nested editor metadata fail closed. Missing private status settings remain distinct from unavailable settings.
- Read operations require the caller's current-generation predicate and recheck the current Auth user and logout fence around asynchronous credential/response work. The existing session controller forwards its current predicate to readAccess; the isolated formal UI forwards the corresponding predicate to board and canvas refresh. Older preview callbacks may ignore the additional argument.
- The new focused test command is `npm run test:production:board-read-transport:v1`.

Verification: the new synthetic transport test file failed in the initial state because read methods were missing, and passed 10/10 after implementation. The changed transport also passed Node syntax checking. The local transport/test Git blob hashes are `e6a6faec376fd15a01915b140cf6a3d0f42ea09d` and `4c3469994f8aa3f9fc5a521c14f8306addf3ddf4` respectively, and the same blobs are used in the commit. These are focused local tests with injected HTTP/Auth responses, not an integrated browser, Admin SDK or Firebase Emulator test. Existing regression suites are deliberately unexecuted. No GitHub Actions dispatch, production runtime, live data read or production app.js change.

Next: implement the remaining authenticated mutation routes, then integrate the production transport into the real Origin host and complete the existing migration, backup/restore and release gates. The production rollout remains NO_GO. Independent code review and real integrated browser/Emulator checks remain pending.

## Authenticated board mutation gateway (2026-12-05)

Goal: reuse the reviewed transaction planners for six board mutation families rather than introduce new persistence paths.

- Added `security/production-board-write-gateway-v1.mjs`. It snapshots and bounds each command before authentication, requires the verified room identity, keeps shared editor/admin authorization distinct from viewer-accessible personal writes, and dispatches only the fixed server-owned contracts.
- Extends the existing host-neutral HTTP boundary with `/api/v1/board/task-edit`, `task-lifecycle`, `schedule-write`, `todo-write`, `sticky-write`, and `status-settings-write`. All six routes are disabled by default and require explicit trusted `enableBoardWrites: true` plus `enableBoardReads: true`.
- Existing planner validators, membership/approval checks, UID ownership, revisions and replay logic remain authoritative inside the transaction. The gateway adds exact historical ACK projection and rechecks identity before success disclosure. Unexpected or lost acknowledgements remain indeterminate and retryable with the same operation ID.
- Existing demo preview, public app.js, production data and deployed routes are untouched. The preview-specific ACK code is retained for compatibility during the regression freeze; consolidation should follow integrated verification rather than changing the established preview without its tests.
- Remaining work includes browser mutation methods and review/read endpoints required by schedule/composite/deletion operations. The six routes are candidate contracts, not a complete production UI.

Verification: new gateway-only synthetic tests passed 8/8 and the gateway passed Node syntax checking. The exact locally tested source/test blobs are `8887b2a92ea2d94de46585f11eae08182b0ce904` and `e9a9e71ceb0331cf96d4d01c4080aceeafd5366d`. The added HTTP/real-planner fixture test is not executed: the full repository cannot be cloned in this environment (GitHub DNS failure). Commands: `npm run test:production:board-write-gateway:v1` and `npm run test:production:board-write-http:v1`. No regression suite, manual Actions dispatch, Firebase Emulator, real production Auth/RTDB or independent review completed. Release remains NO_GO.

## Authenticated browser mutation transport (2026-12-05)

Extended the existing production browser transport in `origin-production-shared-status-transport-v1.mjs`, without adding another Auth/session or HTTP client:

- Exposes `writeBoard(scope,route,intent,isCurrent)` and `writeStatusSettings(scope,intent,isCurrent)` matching the isolated UI callback interfaces.
- All six reviewed write routes are fixed and known; commands are snapshotted before asynchronous work, root fields and critical IDs/revisions are checked, and both intent and HTTP envelope sizes are bounded. The existing trusted server validators remain the final authority on command semantics and nested payloads.
- Shared task/schedule writes require editor/admin scope; viewers may submit own ToDo, sticky and status preference writes.
- Uses the same verified Firebase credential, room/user fence, no-store HTTPS POST and generation checks as the existing read transport. No client-selected identity, raw database path, cookies or automatic retry.
- Exact acknowledgements are tied to deterministic create IDs or existing record IDs and revisions, including the linked schedule revision for composite task creation. Status-setting ACK validation reuses the existing browser-safe contract. Lost/malformed ACKs or changes after dispatch remain indeterminate and require the same request ID for replay.
- The server-side receipt validation remains separate during the regression freeze. The public UI and legacy persistence paths are not switched to the new transport.

Verification: new synthetic browser transport tests failed before implementation (missing write methods), then passed 10/10. Node syntax check passed. Locally verified Git blobs: `4493e56e826625743276293cc424f820f323c9ca` (transport) and `5d89cce373d54beca57eff9cc8e788845efd0464` (tests). Command: `npm run test:production:board-write-transport:v1`. No regression tests, Actions dispatch, real Firebase, production UI or integrated HTTP/browser test. Independent review is pending.

Next: connect schedule options/overlap/deletion and task deletion impact review to authenticated read APIs and browser callbacks. Knowledge and mixed deletion remain separate work. Keep all production deployment, billing, Rules and migration gates blocked until separately approved and verified.

## Authenticated schedule and task review routes (2026-12-05)

- Added a fixed, read-only production review gateway and a shared browser/server wire projection. Both enforce exact scope and minimal response fields. No raw room, arbitrary UID, internal metadata or private records are returned.
- Added four opt-in routes: `/api/v1/board/schedule-options`, `schedule-review`, `schedule-delete-review`, and `task-delete-review`. Explicit `enableBoardReviews:true` requires enabled board reads and trusted metadata adapter support. They are disabled by default.
- Reuses existing schedule option/overlap/deletion and task deletion planners. Options read only fixed metadata leaves. Overlap reads only shared schedules and association-dependent tasks. Deletion alone uses a bounded server-only room snapshot. Confirmation is not a reservation; existing mutation planners re-evaluate the command on write.
- Browser transport exposes the four existing UI callback names, checks current credential and generation, validates the exact response, and refuses unexpected data, stale scope or pre-approved review commands. Existing preview and public app are unchanged.
- Focused local tests: review gateway 7/7 and browser transport 5/5, with Node syntax checks for the three new/changed locally tested modules. The HTTP/real-planner and Admin SDK wiring is source-inspected only, not executed. Local checkout via GitHub still fails DNS resolution; no Actions or regression execution. The matching source/test blobs were verified during upload.
- Knowledge detail, knowledge writes and mixed task/knowledge deletion remain separate pending contracts. No deployment, production data access, billing or Rules change. Production NO_GO.

## Authenticated knowledge and mixed deletion candidate (2026-12-05)

- Extend the existing read/write gateways and browser transport with knowledge detail, create/edit/unlink, and reviewed task/knowledge deletion. The demo service remains fenced to its demo project; new production-only entry points share the same existing planners and durable replay checks.
- Four HTTP routes: `/api/v1/board/knowledge-detail`, `knowledge-write`, `task-delete-review-v2`, `task-delete-v2`. Explicit trusted `enableBoardKnowledge:true` is required in addition to enabled board reads, writes and reviews. All four routes remain disabled by default, including preflight; the existing capability hint is advertised only for shared editors when the complete gate is enabled.
- The browser validates both task and knowledge revisions and the room/user/request-derived knowledge ID. Mixed deletion uses the exact immutable review object, a memory-only binding, the effect count and the same request ID for explicit retry. The server revalidates the actual room and confirmation inside the existing atomic planner. No duplicate storage model or public UI change.
- New local synthetic tests: 11 failed before implementation, then 11/11 passed; source and test blobs matched the uploaded bytes. Node syntax check passed for the modified browser transport. Test command: `npm run test:production:knowledge:v1`. The real HTTP routing, actual planner/Admin integration, Auth/RTDB Emulator, independent review and deployment checks remain unexecuted. No regression or Actions dispatch. No live data, Rules or billing changes. Production NO_GO.
