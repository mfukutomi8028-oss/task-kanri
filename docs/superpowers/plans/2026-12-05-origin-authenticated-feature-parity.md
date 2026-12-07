# Origin authenticated feature parity and host integration plan

> **Status: source inspection and isolated host composition; Production NO_GO.** Baseline candidate: cff895381aa5c3ecc7d548a602de9ecb98bb47e8 (Draft #1066). Public entry remains Ver.683.

## Goal

Preserve existing Origin behavior when replacing browser-selected identities and legacy persistence with verified Auth and server-authorized roomsV2. A contract or synthetic test is not proof that the current public UI is connected or that migrated production data is representable. Do not remove or silently disable existing features as an incidental consequence of cutover.

## Source-grounded feature gap inventory

Reviewed index.html (Ver.683 app entry, task/status/user/category/template/schedule/recurrence dialogs), app.js (named persistence, recurrence, schedule-copy, comment, checklist and bulk functions), origin-modern-v372.js (Origin memo, inbox, template, recurrence, comments, message links), work-features-v167.js (memo and task start operations), the formal preview UI, formal-board-read-v1.mjs, staged-task-lifecycle.mjs, production browser transport, and the existing migration inventory. This is a first-pass source inventory, not an exhaustive event-handler or runtime audit.

| Feature family / current source evidence | Authenticated candidate at baseline | Required work before cutover |
|---|---|---|
| Login, verified membership, viewer/editor/admin | Session controller, access API, transport; isolated preview | Real production host, role-aware public layout, account-switch/private-state purge and actual PC/iPhone auth checks. No browser-selected identity fallback. |
| Ordinary tasks: app.js, task dialogs, drag, timeline | Task read projection; basic create and title/description edit; reviewed status and deletion | Full task field and editor parity: assignee/category/priority/requester/date/time/tags/checklist/pin; detailed reads, validation, navigation and drag behavior. Composite schedule creation is not evidence of general full-field edit support. |
| Recurrence: nextRecurringChild, commitRecurringDelete; originRecurrenceEditor; recurrence-series-v354.js | Existing lifecycle deliberately excludes recurrence mutations | Atomic reviewed occurrence/series lifecycle, history and reserved-date behavior; preserve three deletion scopes and relations. |
| Templates / duplication / bulk: originTemplateEditor, duplicateTask, applyBulkAction, openOriginBulkReview | No equivalent dedicated production commands in transport | Explicit metadata, duplicate/bulk impact/revision and all-or-nothing contracts; preserve template/duplicate behaviors. |
| Schedule: saveScheduleFromForm, copyScheduleOccurrences | Candidate single create/edit/delete, overlap review and related-task/composite operations | Copy/multiple dates/series and calendar UI parity, permission-aware option sources; verify legacy IDs and related records. |
| Activity: addComment, toggleChecklist, comment-mentions/reactions modules | Task summaries, selected lifecycle history; no complete dedicated comment/reaction/checklist routes | Scoped activity detail and append/edit/delete policies; mentions, reactions, notifications and history integrity. |
| Knowledge: createKnowledgeFromTask, unlinkKnowledgeFromTask | Candidate detail/create/edit/unlink and mixed deletion for reviewed formal IDs | Public detail/navigation/search/editor parity and migrated-ID compatibility. |
| ToDo / personal sticky: createTodo, updateTodoDetails, promoteTodo, origin-personal-sticky-v659.js | Candidate own-private writes and ordering; sticky canvas adapter | Full UI, promotion/links and legacy-format/owner parity; no private data exposure across account changes. |
| Custom statuses / categories / users: manageStatuses, manageCategories, manageUsers | Own status settings and used-status review/retirement contracts | Category/user/admin metadata management and invitation/approval lifecycle need separately reviewed server contracts. |
| Business memo / task start: work-features-v167.js commitMemo, deleteMemoByIdV167, persistStartDate | Bounded read projections only | Rich memo write/reorder/pin/color/copy/promote and task-start writes with proper shared ownership. |
| Inbox / reminders / archive: originInboxRead, workflow-v152.js, reminders-v152.js, archive-ui-v182.js | Own inbox/reminder summaries; no corresponding full mutation route | Read state, notifications, reminders, archive/restore and relationship/retention behavior. Preserve external dependencies. |
| Messaging: origin-messaging-entry.js, workspace-messaging-*.js | Existing separate Firebase roster/device and Supabase persistence; not covered by roomsV2 board transport | Bind verified account to approved existing person/device without duplication; preserve threads, attachments, actions, drafts, and read/notification flows. Never fall back to legacy display-name authority. |
| Search, filters, favorites, board/list/timeline, stats, layouts, themes | Limited preview summaries and controls | Reuse current presentation logic against reviewed projections and scoped preferences; verify device-local settings and stale-cache isolation. |

Cross-cutting: current server projections have bounded collection/field limits and deliberately reject unsupported data. Inventory actual counts, unknown legacy fields, IDs, revision formats and relationships before enabling migration; do not loosen validation or silently drop records to make a cutover pass.

## Host composition (implemented candidate)

- `security/browser-account-host-environment-v1.mjs` provides HTTPS/Web Locks guarded browser observer and logout-guard configuration. The 5-second visible-tab poll follows the existing preview cadence; focus, visibility return and pageshow request fresh server authority. Browser online/offline signals are only connectivity hints. Unsubscribe removes timers and listeners.
- `origin-production-account-host-v1.mjs` composes the existing durable browser logout guard and production transport with one injected non-emulator Auth app, explicit project ID, room and API URL. It returns the callback contract expected by the existing formal UI/session controller. No SDK initialization, public entry, HTML, deployed routes, direct database access, storage of credentials by this helper, or legacy fallback is added.
- Existing loopback preview entry is intentionally left unchanged until integrated verification. It remains a distinct isolated harness, not an alternative production login. The eventual production host must own one session controller per Auth instance, and dispose and purge on replacement; it must not load legacy app.js alongside protected board content.
- The environment unit tests failed 0/4 before implementation and passed 4/4 after implementation (synthetic browser EventTarget, storage handles and timers). Node syntax checks passed for the two new modules and test. Run `node --test test-harness/browser-account-host-environment-v1.test.mjs`. Full repository checkout was unavailable (GitHub DNS resolution failure); actual Auth SDK, guard/transport composition, UI and integrated runtime were not executed. Independent review remains pending. No regression or Actions execution.

## Release-first engineering sequence (approved 2026-12-07 JST)

The owner approved prioritizing the coordinated authenticated release over completing every isolated feature expansion first. This section supersedes the earlier engineering order, not the feature-parity requirement or production gates. Baseline: Draft #1066 at `290af9b193b4222fd27b1518480ffa0ff0f9e5ad`. Do not infer overall release readiness from the number of draft modules or locally passing helper tests.

### Current evidence and priorities

The table above is a baseline inventory, not a live progress meter. Since that baseline, the draft contains detailed creation/detail/collection editors, custom status, task activity/thread replies, mentions/notification/inbox candidates, and ordinary and recurring lifecycle candidates. Their respective checkpoint documents distinguish focused execution from unexecuted gateway/UI integrations. In particular:

- Auth/session, role guards, runtime-neutral Admin adapter, HTTP gateways and browser transport exist as candidates; they are not a running production service or connected public app.
- The single-removal and repeated-interior recurrence drafts preserve original identifiers, counts and receipts. Mixed deletion scopes, rule changes after a partial deletion, dependency treatment, persistence and end-to-end authorization remain unresolved. The scope checkpoint records the exact constraints. Do not expose isolated helpers as a public write capability.
- Migration is source inventory and synthetic projection evidence, not an actual production audit or restore rehearsal.

Use the following states for each feature family: absent, isolated candidate, integrated in non-production, verified for migration/cutover, released. A source-only connection is not an integrated pass. Record the exact files, commit, evidence and outstanding blocker when advancing a state. Report overall milestone movement at meaningful boundaries, rather than treating each helper as a release increment.

### M1 — One complete authenticated vertical slice (highest engineering priority)

- [ ] Inventory the actual route/contract registrations and opt-in flags in `security/room-shared-status-http-v1.mjs`, `security/firebase-admin-room-service-v1.mjs`, `security/production-board-read-v1.mjs`, `security/production-board-write-gateway-v1.mjs`, `origin-production-shared-status-transport-v1.mjs`, `origin-production-account-host-v1.mjs` and the existing `test-harness/staged-auth-ui-v580/formal-preview-http.mjs`. Compare against existing formal UI callbacks; identify which implemented ordinary-task routes are unreachable.
- [ ] Compose login/session, scoped board read and ordinary task create/detail/edit/status/delete using the existing contracts, host adapters and UI in a single isolated, synthetic-data integration path. Use the existing verified Auth and current editor/admin checks; preserve existing same-request-ID retry and account-generation fencing. No legacy display-name or direct-RTDB fallback. Do not duplicate the existing editors, transport or trusted planners.
- [ ] Prepare and perform only new-slice minimum functional checks: approved editor can create/read/update/delete a synthetic task; viewer cannot write; stale revision cannot overwrite; same-ID retry does not duplicate; account switch purges old data/drafts and fences obsolete responses. Use the existing HTTP harness and targeted test files, including `test-harness/production-board-write-http-v1.test.mjs` and `test-harness/formal-preview-http.test.mjs`, adding narrowly scoped new cases rather than running the old suite. Full repository retrieval and actual Emulator/host availability must be recorded. If integration cannot be executed in the current environment, mark it unverified and proceed with other safe implementation; do not claim it passed.

Exit: one end-to-end non-production path with the existing authentication, board view and actual ordinary task persistence connected and evidence recorded, or an explicit environment blocker with the precise missing execution steps. Unverified integration is not permission to release.

### M2 — Broad existing-feature parity through integrated feature slices

- [ ] Connect already-built task detail, tags/checklist, activity/comment/reply, mentions, inbox/read/archive and custom status candidates to the same host and actual UI. Fill missing edit/delete/reaction and notification behavior using approved ownership and retained audit evidence. Do not repeatedly build isolated variants while the common host path remains disconnected.
- [ ] Cover existing high-frequency actions: task duplication/templates/bulk and schedule copy/multiple dates. Audit existing `app.js` and `origin-modern-v372.js` handlers first; reuse validated creation/mutation planners, reviewed selection/impact, idempotency, atomic revisions, and existing UI. Verify the newly implemented path using synthetic records and exact action-specific cases.
- [ ] Cover business memo/start, knowledge links, personal ToDo/sticky, inbox/reminders/archive, categories/users/admin metadata, and preference/search/layout flows. Preserve own-private versus shared boundaries and all current functionality. Record each family as an integrated slice or explicit unresolved blocker.
- [ ] Integrate existing messaging through verified UID-to-approved-person/device mapping without duplicate person IDs, preserving existing threads, attachments, drafts and interactions. Existing Supabase and device identity data remain separate from the RTDB projector.
- [ ] Close the recurrence parity blockers in one consolidated slice: existing three deletion scopes, mixed/repeated operations, rule editing, generation counts, start/reservation behavior and dependencies. Use the already staged modules as source evidence; prefer one authoritative recurrence lifecycle/dispatch and coherent history rather than extending four unrelated routes indefinitely. Review the old public recurrence semantics and safely consolidate before enabling capability. The current recurring-scope plan remains the detailed blocker list.

Ordering within M2: choose the most valuable reachable existing workflows and smallest safe end-to-end slice; avoid speculative extra features, cosmetic polish, exhaustive helper variants or repeated refactors while whole feature families remain disconnected. Existing user-visible semantics, data integrity, security and correctness are mandatory, not discretionary polish.

Exit: every existing feature family in the inventory has a compatible authenticated path; unresolved actual behavior blocks cutover rather than silently disabling or removing it.

### M3 — Deployment and migration preparation (parallel safe preparation)

- [ ] Reconcile actual backend/runtime options, cost and owner/operator decision against `2026-12-05-origin-shared-status-production-rollout.md`. Prefer no new paid service if feasible; no billing-plan change or paid deployment without explicit owner authorization.
- [ ] Prepare the production inventory, identity mapping, actual Rules read-only inspection plan, backup/restore and cutover/rollback scripts/procedures following `2026-12-05-origin-production-data-inventory.md`. Perform synthetic round-trip/restore work where safe and permitted; distinguish unknown real data from synthetic examples. No live access, data mutation or production settings change is authorized by this engineering plan.
- [ ] Complete real Origin presentation/host wiring against scoped server projections; isolate the legacy public app until all mandatory functionality is covered. No mixed legacy `rooms` and authenticated `roomsV2` writes, public Admin credentials or automatic fallback.

Exit: production runtime/cost accepted, actual identity/data inventory and independent recoverability proven, and coordinated rollout plan ready. Production connection and migration authorization are separate from code preparation.

### M4 — Release gate and coordinated cutover

- [ ] Apply all mandatory gates in the production rollout and data-inventory plans: actual Auth/Rules/server integration, authorization boundary review, data preservation, approved identity mapping, verified backup/restore, legacy-write shutdown, cache/version handling, PC/iPhone smoke, rollback and operator/cutover approval.
- [ ] Until 2026-12-31 JST inclusive, omit old-suite/partial regression runs and automatic Actions regression dispatch per owner policy; run only indispensable new-feature/safety-critical checks. If an indispensable deployment check cannot be executed, keep NO_GO. From 2027-01-01 JST, run required regression at the appropriate major release gate. Never mark a skipped or unavailable check passed.
- [ ] Only when all release blockers are resolved and required approvals/checks are recorded, deploy the coordinated release and confirm actual endpoint, served UI version, commit, scoped writes and rollback readiness. The draft branch or PR alone is not a public release.

### Execution and reporting rule

Proceed autonomously across approved safe work in dependency order, prioritizing vertical slices and meaningful release milestones. Record current SHA, implemented versus verified work, actual failed commands and remaining blockers at each checkpoint; no artificial approval stop between ordinary development steps. Ask the owner only for material changes, cost, production actions or otherwise unavoidable blockers. If the environment prevents integrated execution, keep the candidate closed, record the blocker and continue safe source/implementation work rather than accumulating increasingly narrow recurrence extensions.

**Release decision:** NO_GO; public entry, main and production remain unchanged. The new ordering does not waive any release gate.
