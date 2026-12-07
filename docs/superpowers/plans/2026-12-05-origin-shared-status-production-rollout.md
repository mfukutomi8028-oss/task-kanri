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
