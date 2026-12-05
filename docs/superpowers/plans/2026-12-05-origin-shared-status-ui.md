# Origin shared-status retirement confirmation UI Implementation Plan

Development-only checkpoint. Do not merge, deploy, create a CI PR or run regression tests.

**Goal:** Connect the existing own-status-settings editor to the authenticated shared-status review and ticket-bound commit, so used labels can be changed only after the user reviews the exact affected count and destination.
**Architecture:** Extend the existing settings controller with a two-phase review/confirm state machine. Preserve the transport's exact frozen review object (the transport holds its ticket in a WeakMap), and reuse existing private writes for unused labels and viewers. Render an explicit impact panel and, for deletion, require a non-completed replacement status.
**Tech Stack:** Node ES modules, native HTML controls, existing formal preview and browser transport.

## Decisions and constraints
- User explicitly requested skipping regression tests and CI. Only focused new behavior tests are added to the repository; do not run the existing regression suite, Emulator suite, GitHub Actions, or CI dispatch. Commit with [skip ci] to a development branch; no PR or main merge.
- Reuse the existing settings panel and controller. No separate screen or full-list replacement.
- For editor/admin, request a shared impact review before any rename/delete. If the server says the status is unused, use the existing private settings writer with the same request ID; it independently rechecks the room transaction. If used, show exact source, target and affected count; only the explicit confirm button may call the ticket-bound writer.
- For viewers, preserve own private preference editing, but do not call shared review/write. A used status is rejected by the existing private writer.
- Delete of a used label requires an explicit existing non-completed replacement from the remaining own list or built-in statuses. Never default to completion or choose a fallback silently.
- Keep the exact frozen review object returned by the transport. It is the WeakMap key for the opaque ticket; cloning or re-projecting it would lose the ticket binding. Do not expose review ID, confirmation digest or task IDs in the UI.
- Preserve the same request ID and ticket on manual retry. An initial pre-dispatch unavailable/expired ticket can be cleared and reviewed again; after an uncertain commit, expiry/restart becomes an uncertain-expired state, disables retry and blocks new operations until the user explicitly discards after checking the latest board and settings. Never automatically issue a new request ID.
- On successful confirmation, refresh both the private status list and shared board. Force board refresh even if the sticky canvas is open. On account/room/role change, existing scope reset purges the review and drafts.
- No production data, Rules, account permissions, HTTP endpoint policy, server authority or recurrence/knowledge behavior changes.

## Review focus
- Exact review object identity survives the editor and is the same WeakMap key at commit.
- Delete target is explicitly chosen, existing and non-completed; source/default cannot be selected as target.
- Viewer cannot obtain a shared review or call the bulk writer, but can still edit own unused preferences.
- A not-in-use review falls back to the existing private writer with the same request ID; it cannot bypass the private planner's current-room check.
- Late review response after session checking is discarded; late commit response remains uncertain.
- Ticket expiry after a prior uncertain commit never starts a fresh operation automatically.
- Successful bulk change refreshes both settings and board, including an open sticky canvas.

## Checkpoint
- [x] Confirm GitHub admin permission and exact parent branch feature/origin-account-auth-shared-status-commit-api-dev at 3b443905dbd10cbe81ed5cfd2c3d9fa5785eac42.
- [x] Extend formal-status-settings-editor.mjs with separate review, confirmation, commit, retry and expiry phases. Keep private unused-status operations and viewer behavior.
- [x] Add delete replacement selector and impact summary/confirm/cancel controls to index.html; connect them in formal-ui.mjs.
- [x] Add focused editor behavior cases for used rename, explicit delete replacement, unused fallback, viewer scope, exact ticket retry, expiry, late review and over-limit. Tests are committed but intentionally not run under the user's no-regression instruction.
- [x] Force an authoritative board refresh after successful bulk change, including when the sticky canvas is open.
- [ ] No runtime browser execution, no regression tests, no Emulator tests, no independent review. Remote workspace does not provide the full local repository. No claim of tested UI or production readiness.
- [ ] Next: continue formal login migration and address remaining recurrence/knowledge dependencies. Before any official release, the user may choose a consolidated release gate; until then this remains isolated preview code.
