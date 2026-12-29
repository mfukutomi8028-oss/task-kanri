import test from 'node:test';
import assert from 'node:assert/strict';
import '../trash-core.js';

const core = globalThis.WorkBoardTrashCore, NOW = Date.UTC(2027, 0, 5);
const plan = (kind, id, body, shared = {}, more = {}) => core.planRestore({ kind, id, body, current: { shared, ...more }, by: '編集', now: NOW, historyId: 'h1' });
const task = (change = {}) => ({ title: '合成', revision: 3, history: [], ...change });

test('親・マイルストーン・子・予定・前提のつながりが、そのまま戻る', () => {
  const shared = {
    projects: { p: { milestones: { m: { name: '節目' } } } },
    tasks: { up: task({ projectId: 'p' }), child: task({ projectId: 'p', parentId: 'up' }), other: task() },
    schedules: { s: { title: '予定', relatedTaskId: '', revision: 2 } }, workflowV148: { dependencies: { t: { other: true } } }
  };
  const result = plan('task', 't', { record: task({ projectId: 'p', milestoneId: 'm', parentId: 'up' }), start: { date: '2027-01-04', revision: 1 }, schedules: ['s'], children: ['child'], knowledge: { k: { title: '手順', taskId: 't' } } }, shared);
  assert.deepEqual(result.lost, []);
  const saved = result.changes['shared/tasks/t'];
  assert.deepEqual([saved.parentId, saved.milestoneId, saved.revision, saved.history.at(-1).text], ['up', 'm', 4, 'ごみ箱から戻しました。']);
  assert.equal(result.changes['shared/tasks/child'].parentId, 't');
  assert.deepEqual(result.changes['shared/schedules/s'], { title: '予定', relatedTaskId: 't', revision: 3 });
  assert.equal(result.changes['shared/knowledge/k'].taskId, 't');
  assert.equal(result.changes['shared/taskStarts/t'].date, '2027-01-04');
  assert.ok(!('shared/workflowV148/dependencies/t/other' in result.changes));
  assert.deepEqual(result.guard, { child: 3, t: -1 }, '戻す間に変わっていたら、全体が書かれない');
});

test('相手が無いつながりは外し、何を外したかを返す', () => {
  const body = { record: task({ projectId: 'p', milestoneId: 'm', parentId: 'up', knowledgeId: 'k' }), schedules: ['s'], children: ['c1', 'c2'] };
  const shared = { projects: { p: { milestones: {} } }, tasks: { c1: task({ projectId: 'p', parentId: 'elsewhere' }), elsewhere: task({ projectId: 'p' }) }, schedules: { s: { relatedTaskId: 'x' } }, workflowV148: { dependencies: { t: { gone: true, thrown: true } } } };
  const result = plan('task', 't', body, shared, { trash: { 'task-thrown': {} } }), saved = result.changes['shared/tasks/t'];
  assert.deepEqual(result.lost, ['マイルストーン', '親タスク', '子タスクの一部', '関連する予定の一部', 'ナレッジ', '前提・関連タスク1件']);
  assert.deepEqual([saved.parentId, saved.milestoneId, saved.knowledgeId, saved.projectId], ['', '', '', 'p']);
  assert.equal(result.changes['shared/workflowV148/dependencies/t/gone'], null);
  assert.ok(!('shared/workflowV148/dependencies/t/thrown' in result.changes), '相手もごみ箱にあるなら、つながりを残す');
  assert.ok(!('shared/tasks/c1' in result.changes), '別の親へ動かした子は、そのまま');
  assert.deepEqual(plan('task', 't', body, {}).lost.slice(0, 1), ['プロジェクト']);
  assert.equal(plan('task', 't', body, { tasks: { t: task() } }).error, 'exists');
});

test('繰り返しの1回だけを戻しても、次回分は増えない', () => {
  const rule = date => ({ seriesId: 'a', occurrenceDate: date });
  const shared = { tasks: { later: task({ recurrenceRule: rule('2027-01-20') }), next: task({ recurrenceRule: rule('2027-01-13') }), before: task({ recurrenceRule: rule('2027-01-01') }) } };
  assert.equal(plan('task', 't', { record: task({ recurrence: 'weekly', recurrenceRule: rule('2027-01-06') }) }, shared).changes['shared/tasks/t'].nextRecurringTaskId, 'next');
});

test('文書は版と下の文書ごと戻り、プロジェクトが無ければ戻さない', () => {
  const body = { index: { project: 'p', title: '手順', parent: 'top', revision: 2 }, body: { text: 'b', revision: 2 }, history: { 1: { by: '編集' } }, text: { 1: 'a' }, children: ['low', 'moved'] };
  const shared = { projects: { p: {} } }, documents = { top: { project: 'p' }, low: { project: 'p', parent: 'top' }, moved: { project: 'p' } };
  const result = plan('document', 'd', body, shared, { documents });
  assert.deepEqual(result.changes, { 'documents/index/d': body.index, 'documents/body/d': body.body, 'documents/history/d/1': { by: '編集' }, 'documents/text/d/1': 'a', 'documents/index/low/parent': 'd' });
  assert.deepEqual(result.lost, ['下の文書の一部']);
  assert.equal(plan('document', 'd', body, shared).changes['documents/index/d'].parent, undefined);
  assert.equal(plan('document', 'd', body, {}).error, 'project-gone');
  assert.equal(plan('document', 'd', body, {}, { trash: { 'project-p': {} } }).error, 'project-first');
});

test('予定・ナレッジ・メモ・プロジェクト、残りの日数', () => {
  assert.equal(plan('schedule', 's', { record: { relatedTaskId: 't', revision: 1 } }, { tasks: { t: task() } }).changes['shared/schedules/s'].relatedTaskId, 't');
  assert.deepEqual(plan('schedule', 's', { record: { relatedTaskId: 't', revision: 1 } }).lost, ['関連するタスク']);
  const knowledge = plan('knowledge', 'k', { record: { taskId: 't', revision: 1 } }, { tasks: { t: task() } });
  assert.equal(knowledge.changes['shared/tasks/t'].knowledgeId, 'k'); assert.deepEqual(knowledge.guard, { t: 3 });
  assert.equal(plan('memo', 'm', { record: { title: 'x', revision: 1 } }).changes['shared/businessMemos/m'].revision, 2);
  assert.equal(plan('project', 'p', { record: { name: 'x', milestones: { m: {} }, revision: 1 } }).changes['shared/projects/p'].milestones.m !== undefined, true);
  assert.equal(core.daysLeft({ at: NOW - 29.5 * core.DAY }, NOW), 1); assert.equal(core.daysLeft({ at: NOW - 40 * core.DAY }, NOW), 0);
});
