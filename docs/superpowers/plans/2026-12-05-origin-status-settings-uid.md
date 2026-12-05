# Origin legacy status settings UID migration Implementation Plan

**Goal:** Bind explicitly mapped, unambiguous legacy per-user status preferences to separate UID candidates in the isolated synthetic migration while retaining the complete original metadata.
**Architecture:** Extend the existing lossless migration adapter, not a second writer. A pure status-settings planner validates exact owner keys and ordered lists and emits an aggregate review report. Only the synthetic Emulator path may stage the UID copy; the public inventory emits no values or identities.
**Tech Stack:** Node ES modules, node:test, existing RTDB Emulator migration drill.
**Spec:** docs/superpowers/plans/2026-12-05-origin-custom-status-read.md

## Global constraints
- Production NO_GO. No main merge, deployment, real records, Rules, UI/API expansion or account approval.
- Source app.js 11280-11435, 11456-11556 and 12829-12832: Classic status owners use NFKC, whitespace removal and 12 UTF-16 units; status labels use NFKC, trim, control removal and 20 units; completion is fixed and normalized comparisons also exist. Original lists and ordering are retained verbatim, no inferred completion or synthetic default.
- Select exact owner + explicit supplied UID, reject normalized collisions, duplicate roster labels, reserved keys and invalid UID/list. A uniquely normalized but non-exact alias still needs manual reconciliation. A 500-entry list and 5000-owner/map review cap are conservative staged bounds, not asserted Classic limits. Require exact completed label and no normalized duplicate labels. Keep ambiguous or malformed settings archived rather than creating their UID candidate; unrelated reviewed lists can be staged. Never assign global meta.statuses to any UID. Do not read localStorage values.
- Retain source metadata in internal/meta for lossless round-trip. In synthetic draft only, store reviewed list as personal/{uid}/statusSettings {ownerUid,statuses}; this is a test candidate, not a live store or write entitlement. Recheck JSON bounds. Compare entire persisted draft and unchanged original via existing verifier. Aggregate report distinguishes eligible and blocked owners; even all eligible is not verified identity approval or device reconciliation. A malformed map is not reviewed even with zero counts.

## Checkpoint
- [x] Prior candidates checked. At initial observation #1046 7 successful jobs, #1047 4, #1048 4, #1049 2 (protocol passed); no failed job then. Admin connector permission confirmed.
- [x] New tests written first. Local node --test test-harness/legacy-status-settings.test.mjs RED 0/7 (missing new planner assertion), GREEN 7/7 zero failures. Node --check of module and test successful. Local base scope blob c4b55ae193f42d26b332767e78afdd55b8047926, helper e7d88364c0f8120bb746ef9d60297a67d5f9185c, test 533cffa63a55c6713a7dfbb7b520e4d94fb28078 match GitHub blobs. Exact focused tests only.
- [x] Integrate into classic-lossless-schema-v576.mjs, preserve original metadata. Add synthetic round-trip, swapped UID mismatch, ambiguous and global-only checks; extend existing Emulator drill for SDK persistence and board non-disclosure. The full integrations have not executed locally.
- [ ] Exact candidate CI protocol, authorization/Emulator and browser regression. Local npm test exits 254 ENOENT in partial workspace (no package.json); no full local checkout or independent reviewer. Do not claim integration passes until evidence.
- [ ] Next: review actual device and identity evidence; design account-scoped read of UID settings and trusted custom state transition options with exact completion semantics; keep legacy fallback and rename/delete separate. Imported knowledge, full recurrence operations, links and operational cutover remain open.
