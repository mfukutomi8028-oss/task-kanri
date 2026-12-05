# Authenticated inbox state Implementation Plan

Baseline 700b4dc0376c2ea9e6ccd13808d1706011fc4895; draft PR #1066. Production NO_GO.

**Goal:** Restore own notification read/unread, archive/restore and task navigation.

**Architecture:** Keep the verified UID-scoped private inbox, add a separate private inboxArchive leaf and atomic room transaction with revision-bound inboxWrites receipt. Existing enableBoardTaskDetails opt-in gates the new read projection and mutation, disabled by default. No direct client Firebase writes.

- [x] New focused wire/planner tests (RED 0/6 missing API, GREEN 6/6; Node v22.16.0). Exact local dependency hashes match baseline staged-personal-write-scope.mjs and staged-room-capacity.mjs. New source and test Git blobs match local hashes. Syntax checks passed for both new modules.
- [x] Implement server handler, HTTP gateway, scoped archive read path and browser transport contract. Archive moves whole record to/from the private leaf, preserves unknown metadata and read timestamp, removes empty collection leaves, rejects mismatched owner/room and duplicate location; current membership/approval and optimistic revision required even for viewer. Exact receipt for historical retries. Each leaf has 500 records maximum; global room capacity still applies. No retention deletion or unlimited growth. New notices still target active inbox.
- [x] Connect existing isolated formal inbox UI: unread count, archive/restore, read/unread, explicit navigation to the projected task card, same-request retry and account-scope cleanup. New browser tests prepared but unexecuted.
- [ ] Real-time notification refresh with a separate own-inbox read path and revision-aware reconciliation (avoid periodically rebuilding the entire board or interrupting edits). Current updates are via the existing verified reload and post-save refresh; no automatic mark-read on navigation.
- [ ] Review independent read snapshots for concurrent archive moves, legacy notification/archival shapes, routing, deletion reference coverage, receipt growth and production Rules/migration/retention. Full repository checkout failed DNS (Could not resolve host: github.com). Integrated execution/independent review pending; no regression, Actions dispatch, production data or main merge.
