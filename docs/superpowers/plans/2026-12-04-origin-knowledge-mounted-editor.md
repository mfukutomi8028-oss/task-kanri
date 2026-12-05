# Origin mounted knowledge editor Implementation Plan

> **For agentic workers:** use test-first implementation and independently review before release.

**Goal:** Mount the staged knowledge editor in the existing formal preview task editor, using the selected-detail API and authenticated knowledge transport.
**Architecture:** Add a focused field adapter and immutable command/outcome helpers. Reuse existing transport validation, form, editor lifecycle, session fences and action controls. Keep new controls hidden without the explicit server capability. No separate data writer.
**Tech Stack:** Native browser form controls and ES modules, node:test, Chromium, existing Firebase Emulator browser harness.
**Spec:** docs/superpowers/specs/2026-12-04-origin-knowledge-lifecycle-design.md

## Global constraints
- Production NO_GO. No main merge, production data, Rules, Pages, account activation or public route changes.
- Only the existing opt-in capability and editor/admin scope expose the task-selected knowledge button. The selected task must have a canonical staged key; the on-demand server detail remains authoritative for eligibility and actions. No viewer or legacy edit path.
- Reuse the existing form, heading, status, save/cancel/delete controls; five fields title/summary/symptom/action/checkpoint with bounded native controls and the existing transport command validator. Keep other editor types and V1 task deletion behavior unchanged. At the live history cap, fields are read-only and only unlink is offered. Unlink requires explicit confirmation that knowledge is deleted and task retained.
- Snapshot command and request ID once, no automatic retries, no-op edits do not submit. Disable fields while saving/uncertain. Explicit uncertain retry uses identical immutable intent, not the refreshed task revision or edited draft. Definitive initial conflict requires reopening; a later conflict after an uncertain request does not prove noncommit. Success requires exact transport ACK and a still-current verified scope. Permission denial purges editor and refreshes session.
- On transient checking/loading scrub protected DOM values, preserve only the active in-memory draft/pending command in the existing editor lifetime, restore only after same scope and opt-in capability return. Clear on logout, pagehide, account/role loss and cancellation. Never persist drafts/tokens. No automatic rebase of changed task revision. Full mounted focus restoration during transient reauthorization and IME behavior require browser verification.
- Existing server remains authority for writes, revisions and dependency validation. No mixed task deletion dialog wiring in this checkpoint.

## Checkpoint
- [x] Prior #1037 run 47345094520 checked candidate 020c4f7f0f132979bc1a52ef6c86776528e80b4b; authorization job 145082661539 emitted FORMAL_ORIGIN_KNOWLEDGE_DETAIL_HTTP_EMULATOR_PASSED plus mixed transaction/HTTP markers. Subsequently all ten jobs succeeded.
- [x] Reconstructed exact local transport and dispatcher sources; baseline partial suite 100/100. New helper tests RED 0/6 (missing editor adapter) then GREEN 6/6. Final node --experimental-loader ./local-missing-unrelated-imports.mjs --test test-harness/*.test.mjs: 106/106, zero skips/failures. Four locally available changed modules/tests node --check passed. Full npm test exit 254 ENOENT package.json in partial checkout. Existing local-only throwing loader for unrelated dependencies is not committed.
- [x] Chromium via Python Playwright: local HTTP navigation blocked by administrator (net::ERR_BLOCKED_BY_ADMINISTRATOR). Isolated DOM component check used actual editor and transport ES module sources with data-URL import resolution, no HTTP navigation or SDK: five controls, required title validation, initial focus, literal HTML-like text, draft restoration, disabled fields and scrubbed DOM values all passed. Local test is not full mounted UI verification. Workspace /tmp/origin-knowledge-editor-20261204.
- [x] Local tested blob hashes: formal-knowledge-editor.mjs aad155ca3508e2a2d2aff40c2f1b4c1848a9bdd7; formal-board-transport.mjs a7a4a36ad3c627506b770dc73404facd6223cf74; formal-preview-http.mjs 5f5495b17222a740db26795d232a863fbf90af6e; staged-knowledge-editor.test.mjs 75e849d78d27c4532dc319eafb7c13ab2e63db95. Remote blobs match.
- [x] Exact existing remote files patched: formal-ui.mjs 3dc74e1ace5fb5899dfe0d509e43bf407647efb8; index.html 02b4c2746d53a86b5b31d95f8520564047eaea24; style.css 1d4077e1c9640b18cf669c48c04d6d8f0f1a8657; formal-browser-emulator.mjs 766eb3d062b53c67da7b480de1717f50d9c164b8. Full UI/harness files not available locally, not syntax- or runtime-verified locally. Their full validation is a CI gate.
- [x] New actual Chromium + Firebase Emulator scenario added to existing formal browser harness: opt-in, create dedicated synthetic task, cancel with unchanged room, create all five values, edit with injected postcommit lost ACK and exact replay, cancel and confirm unlink retaining task, revoke approval and assert DOM scrub, sign out, restore original synthetic snapshot, viewer control hidden. Expected marker FORMAL_ORIGIN_KNOWLEDGE_EDITOR_BROWSER_EMULATOR_PASSED. This scenario remains unexecuted.
- [ ] Independent reviewer unavailable in current environment; full candidate CI and mounted browser marker required. Do not relax or skip checks to resolve any failures.

## Next gates
- [ ] Check latest candidate CI and exact mounted editor marker; review actual keyboard/focus, periodic reauthorization/IME, failed detail read, stale draft and scope loss. Fix any failures before integrating.
- [ ] Extend existing reviewed task deletion dialog/transport to V2 mixed effects without changing V1 fallback; show retained schedules and deleted knowledge distinctly, cancel and safe exact retry, mounted tests.
- [ ] Resolve provisional history bounds and references, migration/backup/restore, real device validation and independent release review. Production NO_GO.
