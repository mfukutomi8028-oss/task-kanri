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

## Ordered next engineering work

1. Expand reviewed task field detail and ordinary task editor/create contracts while preserving immutable history, revision, UID permissions, recurrence restrictions and strict ACK. Reuse the current trusted planners; do not accept arbitrary field paths. Add new focused contract tests, then integrate transport.
2. Add recurrence, bulk/duplicate/templates, schedule copy and activity as separately reviewed command families, with atomic impact/revision checks where needed. Address memo/start, inbox/reminder/archive and metadata management. Link existing messaging identity and personal-device behaviors without leaking data across accounts.
3. Connect the existing Origin presentation to the production host using an explicit trusted configuration and reviewed server projections. Maintain the legacy public entry until the replacement has feature parity and authenticated data coverage. No parallel direct-RTDB writes or automatic fallback. Validate all event handlers and lifecycle cleanup, draft handling and scoped layout preferences.
4. At the approved release gate, run targeted integration, then required regression/security review, real Rules and UID verification, independent backup/restore, migration dry run, legacy-write shutdown, rollback and PC/iPhone smoke. Follow the separate data inventory and production rollout documents; no billing change, deployment or live data access in this checkpoint.

**Release decision:** NO_GO; public entry, main and production remain unchanged. This matrix is a release checklist, not permission to remove functionality or approve migration.
