# Origin incoming recurrence review and guard Implementation Plan

**Goal:** Prevent isolated ordinary-task and knowledge mutations when another task refers to the target through a Classic recurrence relationship.
**Architecture:** Extend the existing shared row guard with an optional trusted task collection. Pass the same snapshot to board projection and new status/knowledge mutations, retain existing deletion dependency scan and historical replay semantics.
**Tech Stack:** Node ES modules, node:test, existing isolated preview.
**Spec:** docs/superpowers/plans/2026-12-05-origin-migrated-mutation-safety.md

## Constraints and design decisions
- Production NO_GO. No main merge, deployment, real data, Rules, client routes, or invented receipts. Do not implement recurrence generation/deletion in this checkpoint.
- Source app.js lines 10343-10435 at e4973f3: recurrence generation saves recurringParentId, nextRecurringTaskId and recurrenceRule.seriesId. Test exact incoming IDs only; ordinary text, unrelated references and the target's own allowed self series do not disable ordinary actions. Do not infer a full room graph from these checks, or assert arbitrary extension/external references are understood.
- Considered broad exact string dependency scans for every update (would incorrectly block ordinary task status with schedule or knowledge links), automatic correction (would alter original data), and a shared explicit recurrence check (selected). Preserve existing broad deletion guard and evidence replay. Knowledge new writes and editor use collection-aware checks; archived proof and existing receipt replay retain current verification semantics. The two-argument predicate is only a row shape check.
- Board projection reads the same task collection. Bound projection is already capped at 500 rows. Status transaction checks its own fresh room snapshot, no new database reads or permissions. Unrelated title/description and schedule edit paths unchanged.

## Checkpoint
- [x] #1047 head e4973f31273b0d47f178b13f4a8534a4868cf27d verified draft/unmerged; base 1704edb0c577dec1f777d4c9830b6f1ff9649424; collaborator admin. #1045 8 success/1 running, #1046 4 success/5 running, #1047 1 success/8 running at initial check.
- [x] Exact local Git blob base guard 89aa6cab98f30923fae52cd3ec841ad55c3eafb0 and scope c4b55ae193f42d26b332767e78afdd55b8047926. Six focused tests RED 2/6, four expected assertion failures (three incoming link types and malformed supplied collection), GREEN 6/6 zero failures. Node --check of guard, unit test and integration fragment. Local guard/test hashes 0312ce5efc481304261ae24f6926d04cdf7bce2b / ca40af2d90bdc64973232b82386c539b4f3bceca; integration fragment 2c72f4bec3cff709ced89c3c06a243aff7198be5. Exact hash gate before candidate commit.
- [x] Add three integration tests in existing compatibility suite for board/status consistency, unrelated links, and new knowledge mutations versus historical replay. Protocol runner discovers .test.mjs files. The new integration cases have not run locally.
- [ ] Full protocol/Emulator/browser checks on the exact candidate. Local Git retrieval failed DNS, full npm test failed ENOENT (partial workspace); independent reviewer unavailable. Do not interpret local focused test as full regression.
- [ ] Actual recurrence series operation compatibility and custom statuses, imported knowledge provenance, external linking, identity and cutover remain unreviewed. No production approval.
