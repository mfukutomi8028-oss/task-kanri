import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-privacy-core.js';

const core = globalThis.WorkBoardProjectPrivacyCore, FROM = 'roomsV2/a', TO = 'roomsV2/p-x';
const bundle = () => ({
  shared: {
    projects: { p: { name: '計画' }, q: { name: '別' } },
    tasks: { a: { projectId: 'p', revision: 3, parentId: 'z' }, b: { projectId: 'p', parentId: 'a' }, z: { projectId: 'q' } },
    numbering: { next: 9, ids: { a: 2, b: 5, z: 1 } },
    workflowV148: { relations: { a: { b: true, z: true }, b: { a: true }, z: { a: true } } }
  }, files: { t_z: {} }, watchers: { a: { u1: '一', u2: '二' } }
});

test('プロジェクトのものだけを移し、外のタスクとのつながりは外す', () => {
  const { changes, guard } = core.planMove({ from: FROM, to: TO, projectId: 'p', bundle: bundle(), members: { u1: '一' } });
  assert.deepEqual(guard, { a: 3, b: 0 });
  assert.equal(changes[`${TO}/shared/tasks/a`].parentId, '');
  assert.equal(changes[`${TO}/shared/tasks/b`].parentId, 'a');
  assert.equal(changes[`${FROM}/shared/tasks/a`], null);
  assert.ok(!Object.keys(changes).some(key => key.includes('/z') && !key.endsWith('relations/z/a')));
  assert.equal(changes[`${FROM}/shared/workflowV148/relations/z/a`], null);
  assert.deepEqual(changes[`${TO}/shared/workflowV148/relations/a`], { b: true });
  assert.deepEqual([changes[`${TO}/watchers/a/u1`], changes[`${TO}/watchers/a/u2`]], ['一', undefined]);
  // 1回の更新の中に、親と子の場所が同時に入ると、Firebase が全体を断る。
  const keys = Object.keys(changes);
  assert.ok(!keys.some(key => keys.some(other => other.startsWith(`${key}/`))));
});
test('番号は空いていれば引き継ぎ、重なる分だけ新しく付ける', () => {
  const target = { shared: { numbering: { next: 6, ids: { other: 5 } } } };
  const { changes, renumbered } = core.planMove({ from: FROM, to: TO, projectId: 'p', bundle: bundle(), target });
  assert.deepEqual([changes[`${TO}/shared/numbering/ids/a`], changes[`${TO}/shared/numbering/ids/b`], changes[`${TO}/shared/numbering/next`], renumbered], [2, 9, 10, 1]);
});
test('添付、受付フォーム、二重の移動は始めない', () => {
  assert.equal(core.blockOf(bundle(), 'p'), null);
  assert.deepEqual(core.blockOf({ ...bundle(), files: { t_a: {} } }, 'p'), { error: 'has-files', count: 1 });
  assert.equal(core.blockOf({ ...bundle(), forms: [{ project: 'p' }] }, 'p').error, 'has-form');
  assert.equal(core.blockOf(bundle(), 'none').error, 'not-found');
  assert.equal(core.planMove({ from: FROM, to: TO, projectId: 'p', bundle: bundle(), target: { shared: { tasks: { a: {} } } } }).error, 'already-moved');
});
test('元のボードの権限の変更は、入っている人と新しい管理者にだけ反映する', () => {
  const boards = { 'p-1': { u: { role: 'editor', name: 'あ' } }, 'p-2': {} };
  assert.deepEqual(core.followMembers(boards, 'u', { role: 'viewer', name: 'あ' }), { 'roomsV2/p-1/access/members/u': { role: 'viewer', name: 'あ' }, 'userBoards/u/p-1': true });
  assert.equal(Object.keys(core.followMembers(boards, 'u', { role: 'admin', name: 'あ' })).length, 4);
  assert.deepEqual(core.followMembers(boards, 'u', null), { 'roomsV2/p-1/access/members/u': null, 'userBoards/u/p-1': null });
});
