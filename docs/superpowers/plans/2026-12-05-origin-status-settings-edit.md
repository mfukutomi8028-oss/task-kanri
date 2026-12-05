# Origin own status settings append and reorder Implementation Plan

> CI-only candidate; do not merge to main or deploy.

**Goal:** Build the trusted transaction planner for adding and reordering already migrated UID-owned status settings, without changing shared task data.
**Architecture:** Reuse the existing personal write scope, canonical label validation, own-settings projection and room capacity policy. Compare the exact ordered list baseline inside the trusted room transaction. Keep the existing two-field settings record; record scoped immutable operation receipts separately. This checkpoint does not expose an endpoint or enable settings writes in any UI.
**Tech Stack:** Node ES modules, node:test, existing isolated trusted room snapshot model.
**Spec:** docs/superpowers/plans/2026-12-05-origin-custom-status-ui.md

## Constraints and design decisions
- Production NO_GO. No main merge, deployments, live data, Rules changes, actual account approval, new route, settings UI changes, shared task rename/delete, recurrence changes or implicit initialization.
- Classic owner names and shared fallback are archival; use only the verified UID. Editor/admin/viewer may edit their own migrated preferences, never another UID or shared records. Viewer does not acquire shared write authority.
- Only add an exact canonical nonduplicate custom label (append to the list) or reorder by an exact permutation. Preserve every existing string and mandatory completed state. Default labels already available in the transition UI are not newly appended. Reorder may preserve legacy labels that are not eligible transition destinations. Reject malformed/missing lists; do not repair or initialize unresolved migration automatically.
- Considered full list replacement (unsafe accidental deletion/rename), new record revision schema (requires changing existing read/migration contract), and exact ordered baseline with operation-scoped receipt (selected for this limited append/permutation operation). Exact baseline comparison is a content-based optimistic concurrency check, not a monotonic revision. A return to identical content is not distinguished. An old operation ID replays only the historical ACK, never restores a former list. No raw settings in receipts. Recheck bounds and scope before returning candidates.
- Use current trusted identity and scope inside the transaction. The new personal settings ledger is private and has no client access; preserve the prior room capacity policy. No tombstones are generated. The subsequent adapter must authenticate the actual token and atomically persist the candidate/receipt. No actual data written in this checkpoint.
- #1053 and #1054 all ten jobs succeeded. #1055 authorization passed including FORMAL_ORIGIN_CUSTOM_STATUS_BROWSER_EMULATOR_PASSED. Browser shard 4 job 145472450820 had 377 passed and three failures due to strict-mode violation in multi-option not.toContainText assertions. The five returned default options are shown in logs. Correct only those three assertions to exact ordered five-element array comparisons, keeping all subsequent checks. This correction remains unverified in full browser CI. No product auth changes.
- Prior #1052 and #1047 intermittent timeout causes remain unconfirmed, even though later exact candidates passed.

## Checkpoint
- [x] Fresh admin connector permission and prior CI results checked.
- [x] Test-first planner RED 0/10 (missing planner), GREEN 10/10. Added existing read/transition compatibility and same-request-ID cross-UID regression tests; combined 12/12 with no failures. Syntax checks of new planner and test passed.
- [x] Exact local dependency blobs verified against parent: personal scope c4b55ae193f42d26b332767e78afdd55b8047926; status contract e9cedeb1fe943b13a70fb353d173c2330293ac80; legacy projection c1d746e811f00d6de144009508027e067a75f974; capacity fd67ab2d63842c1eddc60af0176d1b0d30752904; status transition 411fccbd395bf282d20064592c8854f3bbdfb477. Tested planner dea8baf5873b6f868ec2e23db1c9232bad95b993 and tests ee7b8b73de59e57061ce62fe41bd60d0df82daf4.
- [x] Correct three browser assertions in existing spec. Do not claim the browser correction passed until CI confirms.
- [ ] Full CI and independent review. Local git ls-remote failed DNS (exit 128); npm test from partial workspace failed ENOENT (exit 254). No independent reviewer tool available. Full browser/Emulator validation not executed locally.
- [ ] Next: confirm CI, then wire the verified account endpoint and transport using this planner and existing transaction service. Validate request bounds, role/UID isolation, retries, durable persistence, unchanged unrelated state, and account generation before adding the settings editor. Address initialization, rename/delete and real migration/cutover separately.
