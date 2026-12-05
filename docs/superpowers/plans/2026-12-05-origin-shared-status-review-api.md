# Origin shared-status review API Implementation Plan

> Development-only checkpoint. Do not merge to main, deploy, create a CI PR or run regression tests.

**Goal:** Connect the shared-status retirement review to the isolated authenticated preview HTTP and browser transport without exposing an execution endpoint.
**Architecture:** Share the existing command syntax between the browser and trusted reviewer. Issue a bounded process-local opaque review ticket only after the server validates the current editor/admin scope and the internal review outcome. Recheck scope after review and keep the internal room confirmation and affected task keys server-side.
**Tech Stack:** Node ES modules, existing loopback preview, Firebase Auth/RTDB demo service.
**Spec:** docs/superpowers/plans/2026-12-05-origin-shared-status-transaction.md

## Decisions and constraints
- User explicitly requested skipping regression going forward. This checkpoint runs only the new feature's focused unit cases and minimum syntax checks; no existing tests, Emulator regression or GitHub Actions dispatch. Save to an isolated development branch with [skip ci] and no pull request. Do not change repo-wide CI configuration.
- The prior turn's uncommitted local files were not present in the current workspace. Reconstruct the intended review contract/store from the confirmed #1064 source, do not claim byte-for-byte recovery.
- Shared status review is opt-in via formalMode:true, sharedStatusPreview:true; CLI requires --formal --shared-status. No new write route or product UI. No production changes, identity changes, Rules, data changes or main merge.
- Reuse existing reviewer parser/limit, moving it to the browser-safe status contract and preserving the previous server exports. Require exact custom-label intent, complete baseline, explicit non-completion target, valid request ID, affected count 1..50.
- POST /formal/shared-status-review uses existing loopback origin and bearer guard, bounded JSON parser, pre/post current approved shared-write scope check, trusted room service. Return only exact scope, request ID, count, source/target status, opaque ticket, expiry. Distinct safe 409 statuses for not-in-use, over-limit, unreviewed and conflict. No task keys or internal confirmation digest in browser response.
- Store only immutable captured command and internal proof/count in process memory. Tickets last five minutes, max 16 live tickets per UID/room and 256 total. An unchanged duplicate review does not extend its existing expiry; a different room snapshot produces a separate ticket. Reject at capacity rather than evict a live review. Process restarts invalidate tickets. No access lease or promise of a successful later write; the writer must recheck current auth and snapshot.
- Browser snapshots exact command/scope before async credential lookup and discards late responses after account/session change. Validate exact scope, HTTP status and review projection. Existing read/write status mappings retain default behavior for other routes.
- A future write route must explicitly resolve the ticket to the captured exact command, revalidate current auth and impact inside the transaction, and address lost ACK after expiry/restart without silently reissuing or reapplying a command. Do not expose server digest as a browser capability.

## Checkpoint
- [x] Confirm current GitHub admin permission and #1064 parent sources.
- [x] Reconstruct shared syntax/projection and bounded review store; write six focused tests first. RED 0/6 missing new functions, GREEN 6/6. Node --check three locally reconstructed/tested modules passed. Exact remote blob hashes match local f6ec6d27bc348655d312db64cd24a94bc04e24cd, 83c67fa383ec76fca332b8872b749db9636fc658, a226ea7783f4df9e49b24da473e22deeaae4c572.
- [x] Integrate new shared parser into reviewer; connect read-only dispatcher, explicit server preview option, and scope-fenced browser transport against exact parent source anchors.
- [ ] Integration/runtime verification of the four remotely patched modules, actual HTTP/Emulator, existing regression and independent review not performed. Local git checkout blocked by DNS. No claim of full regression success or release readiness.
- [ ] Next: implement ticket-bound authenticated write endpoint and browser transport with explicit user confirmation, exact immutable replay and expiry handling; then connect UI. Preserve existing unused-status operations and current recurrence/knowledge restrictions. Production NO_GO pending indispensable integration and safety validation.

