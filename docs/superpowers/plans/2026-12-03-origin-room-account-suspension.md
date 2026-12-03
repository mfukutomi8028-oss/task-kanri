# Origin Room Account Suspension Implementation Plan

2026-12-03 / base c85b356b9608df484e6ca6b3a5d2fed1d5d82c1e / staged, production NO_GO

**Goal:** Stop a verified person's board access and every existing messaging device binding in one room without deleting records.

**Architecture:** A trusted room-suspension request validates the existing formal Firebase identity, then rechecks the actor's current administrator role, exact target UID/personId mapping and device bindings within an atomic scope transaction. The scope adapter is a contract, not a production root transaction or HTTP route.

**Tech Stack:** Node.js, existing Firebase Auth verification, RTDB transactional adapter contract, node:test.

**Spec:** docs/superpowers/specs/2026-12-02-origin-account-auth-design.md

## Implemented contract
- security/staged-room-account-suspension.mjs: handleStagedRoomAccountSuspension(request,service) consumes authorizationHeader,roomId,intent:{uid,personId}; service supplies verifyIdToken,expectedProjectId,now,transactAccountScope(roomId,update).
- Callback receives scope {roomId,room,roster,bindings}; returns updated scope or undefined. Adapter returns {committed,snapshot:{val()}}. The adapter MUST provide a complete room/roster/binding snapshot and atomic conditional commit across the board and messaging scopes, including retries. A series of independent updates is insufficient; no actual adapter exists yet.
- Verified password/email, approved current administrator only, exact target UID/personId mapping and roster existence; duplicate formal mapping or other formal UID counted as legacy alias -> conflict. No self-suspension, name guessing, or client-supplied acting UID.
- Set board approval=false, record suspendedAt and suspendedByUid; for all existing matching messaging bindings in that room set approved=false and active=false. Preserve role, UID, personId, messages/board history, other members and roster. No deletes, no automatic reactivation, no global Firebase Auth disable/revoke in this operation. Old single-device revocation remains distinct.
- Verify the final durable scope for success, never assume success from an earlier callback or committed flag. Already stopped is no-op; lost acknowledgement -> indeterminate. No raw IDs in response. Until the future resume workflow exists, retrySameTarget is restricted to this staged one-way stop operation; production requires a request ID and lifecycle epoch so delayed stop retries cannot undo a subsequent approved restoration.

## Verification
- [x] New tests in test-harness/staged-room-account-suspension.test.mjs before implementation: RED 0/12 (handler absent).
- [x] GREEN node --test test-harness/staged-room-account-suspension.test.mjs test-harness/staged-personal-write-request.test.mjs test-harness/staged-personal-sticky-write.test.mjs test-harness/staged-personal-todo-write.test.mjs: 50/50, 12 new + 38 regression, using real request handlers/planners and synthetic transaction/auth adapters. Existing four source dependency blob SHAs checked against prior commit. Tests include current approval, new alias on retry, malformed scope, wrong target, lost acknowledgement, cross-identity conflict, and actual existing ToDo writer rejecting the stopped account.
- [ ] Full repository local test unavailable (GitHub DNS resolution failed; partial checkout npm test reports Missing script: test). GitHub Actions will exercise Protocol discovery; real Emulator cross-scope transaction, direct Rules/API/attachment authorization and independent review not yet tested for this change.
- Previous commit c85b356b9608df484e6ca6b3a5d2fed1d5d82c1e CI Run 47005683632 was completed successfully including all nine component jobs and regression final gate.

## Remaining gates (production NO_GO)
1. A scalable, tightly scoped, genuinely atomic coordinated stop adapter, or an independently verified deny-first per-person suspension fence shared by all authorization paths. No production root DB transaction. Test readback and races against simultaneous provisioning/reapproval; legacy approve-device and register paths must not bypass a person suspension. Do not expose management routes or perform live changes before verification.
2. Separate room removal vs lost device vs account-wide deactivation. Account-wide disable/revoke must enumerate verified rooms and aliases, confirm scope, handle partial failure safely, block all relevant already-issued tokens; Firebase Auth revocation alone cannot instantly block all RTDB/Supabase paths. Account-only users without personId need separate supported stop contract. Never assume stopped on unconfirmed response.
3. Runtime verification through combined board Rules, messaging Rules, Edge services, cached token verifier, attachment upload/download/lease, realtime listeners and browser privacy cleanup. Confirm historical messages and other users remain intact. Add isolated Emulator and regression tests before release. Preserve existing device approval and no-auth live behavior until coordinated migration.
4. Design safe admin-only reactivation, lifecycle epoch and durable operation audit; authorize restoration independently, never infer identity from names. Record operational reconciliation for corrupt bindings and explicit fallback emergency stop. Real data migration and production Rules remain NO_GO.
