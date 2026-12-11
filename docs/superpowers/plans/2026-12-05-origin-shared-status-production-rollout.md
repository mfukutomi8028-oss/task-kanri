# Origin shared status retirement production rollout

> **Status: BLOCKED / Production NO_GO.** This plan records the path from the isolated authenticated candidate to a real Origin release. It does not authorize production data access, billing changes, Firebase Rules changes, deployment or cutover.

## Goal

Release used custom-status rename/removal through the real Origin UI while preserving the current task data, user identity boundaries, atomic task updates and recoverability.

## Verified current state

- Main is Origin Ver.683 at `1704edb0c577dec1f777d4c9830b6f1ff9649424`.
- The current public `app.js` uses `rooms/{roomId}` and the browser-selected `systemTaskUser`; that value is a legacy display/user key, not a verified Firebase Auth UID.
- The current public UI already implements custom status rename/removal. `renameStatus` and `deleteStatus` update the current user's `meta.statusesByUser` preference and affected shared tasks together through `commitMetaAndTaskUpdates`, which uses one RTDB root transaction with meta/task revision checks. This is existing legacy behavior; do not add a duplicate status manager.
- The repository's `firebase-rules.json` still contains room-level `.read: true` and `.write: true`. The actual rules currently applied in Firebase Console have not been inspected and must not be inferred from this file.
- Main's `firebase.json` configures the database emulator only. Main's `package.json` has no Firebase Functions dependency or production API/deploy script. `security/room-promotion-api-v574.mjs` explicitly describes a pure contract, not a running HTTP server/router.
- The public app is a static Pages application. The production app does not currently call the new `roomsV2` authenticated API.
- PR #1064 is the account-auth / `roomsV2` foundation candidate. Its latest recorded candidate workflow run completed with all 10 jobs successful, including the shared-status transaction emulator marker. It remains a Draft and the production rollout gate remains NO_GO.
- PR #1065 adds an opt-in loopback-only emulator preview: review/write HTTP routes, strict browser transport, a local confirmation UI and focused test cases. It does not register a production endpoint, alter the public `app.js`, change Firebase Rules or deploy a server. Its new route/UI tests have not been executed.
- The existing authenticated candidate deliberately uses the demo Firebase project and Admin SDK adapter that rejects non-emulator configuration. It must not be pointed at production as a shortcut.

## Key architectural decision

Do not publish a hybrid in which the public app still writes `/rooms` directly while a new authenticated status endpoint writes `/roomsV2`. Do not expose Firebase Admin credentials or allow the browser to perform the bulk mutation.

A real authenticated release needs a trusted production server boundary (recommended: Firebase Cloud Functions v2 HTTPS with the Admin SDK, subject to explicit billing approval) and a coordinated migration of the public board to the authenticated `roomsV2` model. The server must verify the Firebase ID token, current UID, email verification, room membership, approval and editor/admin authority; it must recompute the impact review and execute the existing atomic planner in one RTDB transaction.

A status-only endpoint is insufficient while other board operations continue to use the legacy unauthenticated `/rooms` path. The authenticated release therefore belongs to the broader account-auth rollout, not a standalone patch to the status dialog.

## Release gates

### Gate 1 — backend and cost decision

- [ ] Select the production server runtime and hosting target.
- [ ] Confirm whether Firebase Cloud Functions v2 / the required billing plan is acceptable. Do not enable billing or deploy without explicit approval.
- [ ] Confirm the production Firebase project and expected RTDB region/URL through an authorized read-only check.

### Gate 2 — production identity and data protection

- [ ] Read-only inspect the actual Firebase Console Rules and connected project. Do not change them during discovery.
- [ ] Define the verified mapping from each legacy room/user key to a Firebase Auth UID and approved identity. Never infer identity from a display name.
- [ ] Inventory every data family and unknown extension: tasks, comments/history, schedules, recurrence, knowledge, business memos, notifications, inbox, personal ToDo, sticky notes, attachments and external Supabase dependencies.
- [ ] Create an independent recoverable backup covering RTDB, Auth identity mappings and attachment/Supabase data; perform and record a restore rehearsal before any production migration.

### Gate 3 — production implementation

- [ ] Implement a production Admin adapter and HTTPS routes by reusing the reviewed trusted planners; keep the loopback preview adapter isolated.
- [ ] Integrate the real Origin UI with verified Auth sessions and the production API. Do not create a second status editor; adapt the existing settings panel.
- [ ] Migrate all board reads/writes and authorization to the new model as a coordinated release. No partial `rooms` / `roomsV2` hybrid.
- [ ] Prepare and verify restrictive production Rules, legacy-client write shutdown, cache/version handling, cutover and rollback procedures.

### Gate 4 — release verification and cutover

- [ ] Run the minimum safety-critical production-candidate checks: actual Auth/RTDB Emulator HTTP integration, atomic status rename/delete, conflict and exact replay, permission revocation, data preservation, restore rehearsal and browser smoke tests.
- [ ] Schedule the broader regression suite at the next permitted regression window. Regression freeze does not waive tests essential to data safety or formal deployment.
- [ ] Obtain independent review of the production authorization and migration boundary.
- [ ] Confirm the operator, cutover window, success criteria and rollback trigger before changing production settings or data.
- [ ] Deploy the backend and public UI only after all preceding gates pass; verify the deployed commit, endpoint and Pages release.

## Runtime-neutral Admin foundation checkpoint (2026-12-05)

A no-cost, non-deployed foundation has been added on the stacked branch `feature/origin-production-admin-service-adapter-20261205`:

- `security/firebase-admin-room-service-v1.mjs` accepts an already initialized Admin SDK app and requires exact non-demo project/database configuration, same-app Auth/Database instances, HTTPS database URL and no Emulator environment variables. It only addresses `roomsV2`.
- `handleProductionRoomSharedStatusReviewV1` and `handleProductionRoomSharedStatusRetirementV1` reuse the existing trusted review/atomic transaction core while keeping the original demo handlers demo-only.
- `npm run test:admin:room-service:v1` is available for the adapter and service-boundary unit tests. It has not been run under the current regression freeze.

This is not a deployed production service: no HTTPS route, Functions wrapper, CORS allowlist, live Admin SDK initialization, credentials, Firebase Rules, live DB access, billing change or migration has been performed. The runtime-neutral foundation reduces duplicate security logic but does not change the NO_GO decision. Detailed record: `docs/superpowers/plans/2026-12-05-origin-production-admin-service-adapter.md`.

## Production HTTP boundary checkpoint (2026-12-05)

The next no-cost server-side step is also implemented on the stacked branch:
- `security/room-shared-status-http-v1.mjs` defines `POST /api/v1/shared-status/review` and `POST /api/v1/shared-status/retire`.
- It requires an injected exact HTTPS Origin allowlist, supports preflight, bearer-only JSON POST, strict request envelope, 128 KiB streaming limit and no-store responses.
- The browser receives only the reviewed count, destination label and opaque confirmation; task IDs/revisions remain server-side. Write responses require the exact request ID and count; uncertain commits retain same-ID retry semantics.
- Focused HTTP tests are added but have not been executed. The test script is `npm run test:admin:room-service:v1`.

No production origin, hosting runtime, endpoint registration or deployment is configured. The code is a host-neutral handler, not a live server. Full board authentication and data migration are still required before exposing it.

## Browser transport checkpoint (2026-12-05)

Added `origin-production-shared-status-transport-v1.mjs` on the same stacked draft. It obtains a short-lived ID token from the current Firebase Auth SDK user, checks password/email-verified claims and editor/admin scope, snapshots the command before asynchronous work, and calls the host-neutral HTTPS routes. It omits cookies, disables caching/redirects, fences account changes and never retries automatically. A post-dispatch uncertainty returns the same request ID for explicit retry.

The module is not imported by main `app.js`, the emulator preview or any deployed page. The production API origin and runtime remain unconfigured. Its focused tests are added but not executed.

## Legacy data inventory checkpoint (2026-12-05)

A source-grounded inventory of the current main Ver.683 RTDB collections, Ver.574 relationship auditor, Ver.576 lossless projection and Ver.582 synthetic Emulator proof is recorded in `docs/superpowers/plans/2026-12-05-origin-production-data-inventory.md`.

The inventory confirms that RTDB tasks, schedules, knowledge, business memos, task starts, ToDos, inbox, reminders, meta, workflow extensions and personal sticky notes have candidate paths. It also makes explicit that Supabase Postgres/Storage, messaging roster/personId/device bindings and device-local preferences are outside that RTDB projection. Their backup/restore and owner mapping remain separate blockers. Ver.576 is in-memory only; Ver.582 is synthetic Emulator only.

## Current decision

The internal shared-status transaction is proven in the prior isolated candidate CI. The current PR #1065 is still useful as a demo-only integration checkpoint, but merging it to main would not release the feature and could create a misleading impression of production readiness. Keep PR #1064 and #1065 in Draft; do not merge, deploy or change production Rules/data yet.

## Next required decision

The next implementation step depends on whether the user approves a production backend that may require a Firebase billing-plan change. Until that is decided, continue only with isolated candidate improvements and documentation; do not introduce a paid runtime or production credentials.

## Authenticated board-read candidate (2026-12-05)

The shared server projection and scoped read gateway now prepare authenticated access, board snapshot and own status-settings routes in the same draft branch. Routes require explicit opt-in by a trusted host; no host or public UI is connected. The next no-cost engineering work is the browser read transport and expansion of authenticated write contracts. The full integration gate and cutover remain NO_GO. See the Admin adapter checkpoint for verification limits.

## Browser read transport candidate (2026-12-05)

The production browser transport now supports the three authenticated read contracts and the existing session/UI adapters forward their current-generation checks. Ten new focused synthetic tests passed locally; the full production/UI/Firebase Emulator integration is unexecuted. No actual host, public entry point, runtime configuration, credentials or live data were connected. Proceed with the authenticated mutation contract expansion on this draft branch, retaining the no-cost/no-deploy constraint and the production NO_GO gate.

## Authenticated board-write candidate (2026-12-05)

The first six reviewed mutation families now have a host-neutral trusted gateway behind explicit opt-in flags. Eight new gateway tests passed locally; the actual HTTP/planner integration test is prepared but unexecuted. Continue with browser-side write transport and schedule/task review contracts. Knowledge and mixed-deletion production routes remain separate work. No public app, hosting/billing, Rules, data migration or deployment change. Production NO_GO remains in force.

## Browser mutation transport checkpoint (2026-12-05)

The six existing candidate write routes now have a compatible authenticated browser transport. New isolated synthetic transport checks: 10/10 passed; syntax checked. Full board integration, schedule/task impact reviews, knowledge/mixed deletion, production hosting and migration remain pending. No regression or production changes; the rollout stays NO_GO.

## Schedule and task review candidate (2026-12-05)

Added four opt-in read-only review routes with matching browser callbacks and shared strict response validation. New focused synthetic tests passed 12/12. Actual HTTP/planner integration and Firebase Admin verification remain unexecuted. Next: knowledge and mixed task/knowledge deletion contracts, then complete the authenticated Origin host integration and release gates. No deployment or production access; NO_GO.

## Knowledge and mixed deletion checkpoint (2026-12-05)

Added the four opt-in authenticated knowledge/mixed deletion contracts with corresponding browser methods, exact ACK and immutable review binding. New synthetic gateway/transport tests: 11/11 passed. Actual HTTP/planner/Emulator integration and independent review remain pending. Next engineering step: audit the remaining public Origin app feature inventory against the authenticated candidate, then build the complete host/session integration without legacy/direct-write fallback. No production migration, deployment or billing authorization; rollout remains NO_GO.

## Release-first engineering order (2026-12-07 JST)

Use the revised [authenticated feature parity sequence](2026-12-05-origin-authenticated-feature-parity.md#release-first-engineering-sequence-approved-2026-12-07-jst): first connect an isolated authenticated ordinary-task vertical slice; then integrate existing feature families, prepare migration and runtime decisions, and complete the release gates. Avoid isolated implementation churn; no existing behavior may be dropped to expedite release. The four production gates above remain authoritative. No hosting/billing change, live access, migration, Rules deployment, main merge or production deployment is authorized by this priority decision.

## Runtime and release-blocker checkpoint (2026-12-11 JST)

Candidate `22b83066d81179a4d3823776abc6ec919987a469` (Draft PR #1066). The existing server composition is now available through `security/production-board-http-host-v1.mjs`; it has no live listener, deployment, service account setup or billing configuration. Do not mistake the previous synthetic account-slice pass at 051b861 for verification of this new composition.

### Runtime comparison and cost decision

- First candidate for an actual runtime: Google Cloud Run service, in a region chosen after confirming the actual RTDB location and organization requirements. It can preserve the existing raw Node HTTP request/response contract with a small server entry, TLS at the platform boundary and the attached least-privilege service identity (no exported private key). This is a provisional engineering recommendation, NOT a selected/deployed service. Cloud Run requires billing to be enabled. Node runtime and SDK compatibility, origin allowlist, exact project and service-account roles must be verified before deployment.
- Firebase HTTPS Functions v2 remains a valid alternative, and was the earlier recommendation. It requires Blaze to deploy; verify the framework's HTTP body handling against the existing bounded-stream parser before choosing it. Do not assume a wrapper is drop-in.
- An already-approved always-on organization-managed Node server may avoid a new cloud-compute bill, but requires suitable secure HTTPS reachability (including mobile use), uptime, patches, monitoring and managed credentials. Availability has not been confirmed. Do not expose a workstation or open inbound hospital firewall ports as a shortcut. Browser-only Firebase Security Rules would require redesign of trusted transaction/review contracts and is not an equivalent drop-in migration.
- Cloud Run request-based free allowance is based on us-central1 prices: 2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds per month (shared across billing account; region and other services affect actual cost). RTDB has separate storage/download charges. Current Firebase pricing table lists Spark 1 GB stored and 10 GB/month downloaded, and Blaze 1 GB stored and 360 MB/day downloaded at no charge, then $5/GB stored and $1/GB downloaded. Check actual usage and applicable rate/region before estimating a total; do not guarantee zero cost. Budget alerts do not enforce a spending cap. If approved, start with no warm minimum instance, bounded maximum instances and a documented cost/availability policy; limits and budgets alone do not guarantee zero spend.
- Official references checked 2026-12-11: https://firebase.google.com/docs/functions/get-started ; https://firebase.google.com/pricing ; https://cloud.google.com/run/pricing ; https://cloud.google.com/run/docs/quickstarts/build-and-deploy/deploy-nodejs-service ; https://cloud.google.com/run/docs/container-contract ; https://cloud.google.com/run/docs/configuring/max-instances ; https://cloud.google.com/billing/docs/how-to/budgets .

### Newly identified release-blocking refresh behavior

Source inspection of `security/browser-account-host-environment-v1.mjs` (57c5c875a5626c01270898ae50214b7a732bb0a6), `security/staged-browser-account-session.mjs` (6d39277fb6620e74bf4fc22199fab595155c0ab9), and `test-harness/staged-auth-ui-v580/formal-ui.mjs` (c48869331b6f1acbea7ce52cc52ff4ef4907b06f) shows a visible-tab timer of 5 seconds calling refresh. Refresh invalidates to checking before reading fresh authority and publishes a new bound snapshot on success. UI publish clears the board / settings reader, and calls loadBoard and loadStatusSettings on bound. This can cause repeated UI lock/reloads, cancelled in-flight reads, and excess reads even if the same account and data remain unchanged. This is source evidence, not a measured live incident. The existing minimum browser check was not a sustained-session or cost measurement. Also the current formal UI still contains demo-account/Emulator wording; actual release entry must remove misleading preview wording without exposing sample credentials as production accounts.

At 8 visible hours/day, 22 days/month, one continuously visible tab has 126,720 timer ticks/month. Illustrative upper-normal successful cycle of three API requests (access + board + settings): one tab 380,160; 5 tabs 1,900,800; 10 tabs 3,801,600; 20 tabs 7,603,200. These are arithmetic scenarios, not actual traffic/billing estimates; hidden-tab behavior, early cancellation, canvas sessions, focus/token events, application operations, preflights, backend read amplification and region may change them. No actual user count or data sizes assumed.

Before paid deployment, measure the complete candidate across several refresh cycles. Fix routine same-scope refresh behavior in the existing controller/UI, not by removing authorization checks or silently extending revocation latency. Mandatory boundaries: auth change, logout, revocation, scope/role change, offline/error must continue to deny and clear as required; obsolete requests must not render or mutate a new user's state; preserve existing drafts and permissions. Fresh server authority remains mandatory for each protected read/write. New implementation must be verified against the exact current source before calling the issue fixed. No production session or polling behavior changed in this checkpoint.

### Immediate execution and migration preparation

- GitHub push permission confirmed; direct checkout still fails DNS (git ls-remote exit 128) and local Playwright Node package is unavailable (MODULE_NOT_FOUND). No new runtime test executed in Chat. Prior operator checkout can be reused to execute only the new `node --test --test-timeout=120000 --test-reporter=tap test-harness/production-board-http-host-v1.test.mjs` file. At the old tested SHA and the current code candidate, package.json and package-lock.json blobs are identical (e9c43f6fb0dede45332ee21aba7629a816bbd69c / e6b9146dc328b6ba14c9e8eae5db85a262577d08). No npm/browser reinstallation, old-suite regression or Actions necessary. The operator script VERIFY_AUTH_HOST_20261211.cmd pins the candidate and checks the existing isolated checkout and unchanged manifests before updating. It is provided separately; Windows execution remains unverified.
- Existing `auditLegacyRoomForV574(snapshot)` already produces aggregate-only read-only inventory; do not create a second migrator. `evaluateLosslessSchemaV576` requires an explicit administrator-reviewed identity map and only proves a bounded in-memory projection. Existing V582 persisted round-trip is restricted to the demo emulator. Follow the production data inventory and backup runbook for approved read-only exports, UID mapping, independent encrypted backup and restore rehearsal. Do not upload raw room data, identity mappings, credentials or attachments to Chat, public GitHub or CI. Do not interpret an empty or inaccessible export as successful migration.
- Gate order: resolve/verify new host composition, address the sustained-refresh blocker, finalize real runtime/cost and existing feature parity, collect separately authorized read-only inventory and validate backups/restore, then perform mandatory authorization and cutover checks. No live access, billing change, deployment, rules change, migration or main merge. Production NO_GO.
