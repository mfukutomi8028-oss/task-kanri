# Origin schedule-to-task Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve Origin's schedule-to-task workflow in a single trusted transaction with no orphan tasks.
**Architecture:** Existing schedule editor seeds an editable task draft; existing task-lifecycle planner builds a candidate containing both records via the schedule relation planner. One transaction, paired receipt validation, exact ACK.
**Tech Stack:** ES modules, Node tests, existing Firebase Emulator and Playwright, no new dependency.
**Spec:** docs/superpowers/specs/2026-12-04-origin-schedule-to-task-design.md

## Global Constraints
- Isolated demo only; production NO_GO. Existing task, schedule and private writer behavior preserved. No main merge/deploy, no live records.
- Separate branch from relation editor candidate until earlier CI completes. Integrate editor alone first; do not mix unverified reverse creation into its gate.
- No second database writer, no client-generated authority or multi-request fallback; no silent loss of seeded task fields. Nonrecurring uncompleted tasks only in this increment. Existing linked deletion restrictions remain.
- Local full checkout unavailable due DNS; use exact verified partial sources, disclose limits and require full CI.

## Review Focus
- Concurrent source association/updated revision: zero mutation, no stray task.
- Derived child request ID collision or forged extra command fields: zero mutation; never accept individual replay as composite.
- Historical composite receipt after later unlink/edit/delete: exact ACK only, no re-creation.
- Checklist IDs stable on transaction retries; labels/date/time validation and no silent lossy field normalization.
- Same-scope uncertain ACK vs different-account switch: same-ID retry only, no private draft disclosure.

### Task 1: safe initial task draft
**Files:** formal-schedule-editor.mjs and test-harness/staged-schedule-task-seed.test.mjs.
**Interface:** scheduleTaskCreationSeed(row) -> null or {source:{scheduleId,expectedRevision},draft} per spec.
- [x] RED: four tests for cross-midnight JST/default fields, missing optional text, unsupported/linked/invalid record denial, independent source capture and fresh editable draft.
- [x] GREEN: implement pure seed using scheduleEditorDraft, no new form/save path. Run node --test test-harness/*.test.mjs in exact partial editor checkout; 34/34 passed, zero failed/skipped, node --check passed. Four seed tests failed before implementation with missing function. Local tested editor blob 98d6082f92b272d79fd89e38e4b139f29b522967, seed tests 37c51b9788e57b6c6e668b886f5aef9caf3c469c; require readback match. Fresh prior candidate retest 30/30. Full npm test exit 254 ENOENT package.json; git ls-remote exit 128 DNS. No full local app/Emulator or independent review.
- [ ] Connect seed only when trusted composite contract and form ready. Do not expose create control prematurely.

### Task 2: atomic trusted planner
**Files:** security/staged-task-lifecycle.mjs, security/staged-schedule-write.mjs (reuse current exports, change only if necessary), new test-harness/staged-schedule-task-create.test.mjs.
**Interfaces:** extend validStagedTaskLifecycleIntent and planStagedTaskLifecycle unchanged outer signature; use existing planStagedScheduleWrite; composite result includes taskKey/revision and scheduleId/scheduleRevision.
- [ ] Write failing fixture tests with source schedule revision 4, unlinked, permitted actor, full task values. Assert one commit yields task revision 1 and schedule revision 5, canonical task fields including due date/time/tags/checklist, unchanged unrelated room data; deterministic ID/checklist; no mutation of input room.
- [ ] Cases: source absent/stale/already linked/unknown or recurring; viewer/suspended; invalid config, malformed date/field, out-of-bound collection, task ID and child request collision, task value validation. Assert deny and room deep-equal. Test old receipts byte-compatible, exact replay after subsequent revision/unlink/deletion, corrupt marker/child receipt or changed payload denied. Test actual linked task/schedule delete denied, normal unlink then deletion allowed; no historical ledger false dependency.
- [ ] RED run new test. Factor canonical task construction and receipt logic without changing previous digests. Implement exact composite branch as spec, require child planner commit, return only whole candidate. Extend creation provenance carefully; no new direct DB call.
- [ ] GREEN run new test plus staged-task-lifecycle.test.mjs, staged-schedule-write.test.mjs, staged-schedule-relation.test.mjs and staged-schedule-selection-overlap.test.mjs, and full suite where available. Commit exact tested files.

### Task 3: authenticated transaction / transport
**Files:** security/room-promotion-request-v572.mjs; formal-preview-http.mjs, formal-board-transport.mjs, formal-write-emulator.mjs in existing staged-auth-ui-v580; new composite HTTP/transport tests.
- [ ] RED tests wrong scope, stale source, extra fields, one transaction only, malformed/partial ACK rejected, late scope change uncertain, exact historical replay. Real Emulator test force race source changed before transaction and real committed ACK loss; assert no orphan and no duplicate.
- [ ] Implement existing task-lifecycle route's explicit composite ACK variant, verify deterministic IDs and exact revisions, existing scope fences, current permission and body cap. Preserve ordinary ACK. Capture nested values before async token, reject malformed before network, immutable same-ID retry.
- [ ] GREEN unit and full real authorization gate, require FORMAL_ORIGIN_SCHEDULE_TASK_CREATE_HTTP_EMULATOR_PASSED. Commit.

### Task 4: existing form integration
**Files:** formal-ui.mjs, index.html, existing task/editor field modules, fixture and staged-formal-account-ui.spec.mjs, formal-browser-emulator.mjs.
- [ ] RED: seed from saved schedule, edit full supported task fields (including tags/checklist), cancellation no mutation; missing options require correction, changed source refuses save, successful task and link with unchanged peer data, late account switch clears DOM, uncertain same-ID retry, no duplicate create. No control for linked/recurring records.
- [ ] Reuse existing task form with bounded extra fields, never overwrite current source from unsaved schedule fields. Save one composite command only. Preserve existing title/body task editor and other routes. No auto-rebase or fallback two requests.
- [ ] GREEN unit, browser, actual Emulator (FORMAL_ORIGIN_SCHEDULE_TASK_CREATE_BROWSER_EMULATOR_PASSED), full CI and independent review. Inspect exact commit and all job logs. No production release until remaining gates.

## Checkpoint
2026-12-04 JST: PR #1022 at dcd552b1b55fdac8a375b35324d517a6d9040e17, run 47285867618 seven of nine component jobs passed and browser 2/3 still running. Editor candidate 37878d8 remains separate; exact ancestry/readback verified. Task seed only on this child branch. Do not cancel or supersede the prior CI; next integrate editor when green, then implement Task 2. No production changes.
