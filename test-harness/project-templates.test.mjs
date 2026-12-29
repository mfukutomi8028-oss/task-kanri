import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-core.js';
import '../project-templates.js';

const { capture, place } = globalThis.WorkBoardProjectTemplates;
const project = { id: 'p', name: '端末の入れ替え', color: 'teal', description: '目的', links: [], statuses: [], milestones: { m1: { name: '準備', startDate: '2027-01-11', dueDate: '2027-01-15', done: true, result: { endedAt: '2027-01-15' } } },
  fields: { f1: { name: '納品日', type: 'date', order: 1 }, f2: { name: '台数', type: 'number', order: 2 }, gone: { name: '古い項目', type: 'text', deletedAt: 1 } } };
const task = values => ({ id: 'a', title: '件名', status: '完了', category: 'PC', priority: '高', projectId: 'p', milestoneId: '', parentId: '', assignee: '佐藤', estimate: 2, actual: 5,
  tags: ['印'], checklist: [{ text: '確認', done: true }], comments: [{ text: 'x' }], history: ['x'], completedAt: 9, startDate: '', dueDate: '', fields: {}, ...values });
const tasks = [task({ id: 'a', milestoneId: 'm1', startDate: '2027-01-12', dueDate: '2027-01-14', fields: { f1: '2027-01-13', f2: 3, gone: 'x' } }),
  task({ id: 'b', parentId: 'a', dueDate: '2027-01-15' }), task({ id: 'c', parentId: 'other', milestoneId: 'deleted' })];
const copy = capture(project, tasks, { needs: id => id === 'b' ? ['a', 'outside'] : [] });

test('関係は写し、記録は写さない', () => {
  assert.equal(copy.base, '2027-01-11');
  assert.deepEqual(copy.project.milestones, { m1: { name: '準備', startDate: '2027-01-11', dueDate: '2027-01-15' } });
  assert.deepEqual(Object.keys(copy.project.fields), ['f1', 'f2']);
  assert.deepEqual(copy.tasks.map(item => [item.key, item.parentKey, item.milestoneId, item.needs]), [['a', '', 'm1', []], ['b', 'a', '', ['a']], ['c', '', '', []]]);
  assert.deepEqual(copy.tasks[0].fields, { f1: '2027-01-13', f2: 3 });
  for (const name of ['status', 'actual', 'comments', 'history', 'completedAt', 'id']) assert.ok(!(name in copy.tasks[0]), name);
  assert.ok(!('assignee' in capture(project, tasks, { withAssignee: false }).tasks[0]));
  assert.deepEqual(JSON.parse(JSON.stringify(copy)), copy, '保存して読み直しても同じ');
});

test('一番早い日付を新しい開始日に合わせ、休みに当たる日を次の働く日へ動かす', () => {
  const next = place(copy, { name: '次の年度', start: '2027-04-01', isHoliday: date => date === '2027-04-05' });
  // 1月12日は4月2日（金）、14日は4日（日）→5日は祝日→6日、15日は5日→6日
  assert.deepEqual(next.tasks.map(item => [item.startDate, item.dueDate]), [['2027-04-02', '2027-04-06'], ['', '2027-04-06'], ['', '']]);
  assert.deepEqual([next.values.name, next.values.milestones.m1.startDate, next.values.milestones.m1.dueDate], ['次の年度', '2027-04-01', '2027-04-06']);
  assert.equal(next.tasks[0].fields.f1, '2027-04-06');
  assert.deepEqual(next.tasks[0].checklist, [{ text: '確認', done: false }]);
  assert.deepEqual(place(copy, { name: 'x', start: '2027-04-01', keepDays: true }).tasks[0].dueDate, '2027-04-04');
  assert.deepEqual(next.categories, ['PC']);
});
