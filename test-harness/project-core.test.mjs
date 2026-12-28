import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-core.js';

const core = globalThis.WorkBoardProjectCore;
const TODAY = '2027-01-15';
const at = date => new Date(`${date}T10:00:00`).getTime();
const task = values => ({ id: 'a', title: '件名', completed: false, completedAt: 0, due: '', startDate: '', projectId: 'p', milestoneId: '',
  parentId: '', assignee: '山田', estimate: 0, actual: 0, ...values });

test('壊れた値や古い値からでも、画面で使える形にそろえる', () => {
  const project = core.normalizeProject({ id: 'p', name: ' 導入 ', color: 'red', links: [{ url: 'javascript:alert(1)' }, { url: 'https://example.com/a' }],
    milestones: { m2: { name: '後', dueDate: '2027-02-01' }, m1: { name: '先', startDate: '2027-03-01', dueDate: '2027-01-31' }, bad: null } });
  assert.deepEqual([project.name, project.color, project.revision], ['導入', 'indigo', 0]);
  assert.deepEqual(project.links, [{ title: 'https://example.com/a', url: 'https://example.com/a' }]);
  assert.deepEqual(core.milestoneList(project).map(item => [item.id, item.startDate]), [['m1', ''], ['m2', '']]);
  assert.deepEqual(core.planFields({}), { projectId: '', milestoneId: '', parentId: '', estimate: 0, actual: 0 });
  assert.deepEqual([core.hours('1.3'), core.hours(-2), core.hours('abc')], [1.25, 0, 0]);
  assert.deepEqual([core.isDate('2027-02-29'), core.isDate('2028-02-29')], [false, true]);
});

test('親子は1段まで。親がいない子や循環は独立したタスクになる', () => {
  const tasks = [task({ id: 'p1' }), task({ id: 'c1', parentId: 'p1' }), task({ id: 'g', parentId: 'c1' }), task({ id: 'lost', parentId: 'none' }),
    task({ id: 'x', parentId: 'y' }), task({ id: 'y', parentId: 'x' })];
  const tree = core.buildTree(tasks);
  assert.deepEqual(tree.roots.map(item => item.id), ['p1', 'g', 'lost', 'x', 'y']);
  assert.deepEqual(tree.childrenOf('p1').map(item => item.id), ['c1']);
  assert.equal(core.canBeParent(tasks[0], tasks[3], tasks), false, '子を持つタスクは、別のタスクの子にできない');
  assert.equal(core.canBeParent(task({ id: 'n' }), task({ id: 'm' }), []), true);
  assert.equal(core.canBeParent(task({ id: 'n' }), task({ id: 'm', projectId: 'other' }), []), false);
});

test('進み具合は、期限切れと期限なしを分けて数える', () => {
  const result = core.progress([task({ completed: true }), task({ due: '2027-01-14' }), task({ due: TODAY, estimate: 2, actual: 1 }), task()], TODAY);
  assert.deepEqual([result.total, result.done, result.percent, result.overdue, result.dueSoon, result.unscheduled, result.estimate, result.actual],
    [4, 1, 25, 1, 1, 1, 2, 1]);
  assert.equal(core.progress([], TODAY).percent, 0);
  assert.equal(core.progress([...Array(199).fill(task({ completed: true })), task()], TODAY).percent, 99, '残りがあるうちは100%にしない');
});

test('バーンダウンは、時間がそろうときだけ時間で数え、未来の実績は出さない', () => {
  const milestone = { startDate: '2027-01-11', dueDate: '2027-01-21' };
  const tasks = [task({ due: '2027-01-13', completed: true, completedAt: at('2027-01-14') }), task({ due: '2027-01-21' })];
  const chart = core.burndown(milestone, tasks, TODAY);
  assert.deepEqual([chart.unit, chart.total, chart.points.length], ['count', 2, 11]);
  assert.deepEqual(chart.points.map(point => point.actual), [2, 2, 2, 1, 1, null, null, null, null, null, null]);
  assert.deepEqual([chart.points[0].ideal, chart.points[10].ideal, chart.points[2].plan, chart.points[10].plan], [2, 0, 1, 0]);
  assert.equal(chart.late, 0);
  assert.equal(core.burndown(milestone, tasks, '2027-01-13').late, 1);
  assert.equal(core.burndown(milestone, tasks.map(item => ({ ...item, estimate: 3 })), TODAY).unit, 'hours');
  assert.equal(core.burndown({ startDate: '', dueDate: '2027-01-21' }, tasks, TODAY), null);
  assert.equal(core.burndown(milestone, [], TODAY), null);
});

test('ガントは、マイルストーン順に親子を並べ、消えたマイルストーンは「なし」へまとめる', () => {
  const project = core.normalizeProject({ id: 'p', name: 'x', milestones: { m1: { name: '一期', dueDate: '2027-01-31' }, m0: { name: '準備', dueDate: '2027-01-10' } } });
  const rows = core.ganttRows([task({ id: '1', milestoneId: 'm1', due: '2027-01-30' }), task({ id: '2', milestoneId: 'gone' }), task({ id: '3' }),
    task({ id: '4', milestoneId: 'm0', due: '2027-01-08' }), task({ id: '5', parentId: '1', due: '2027-01-20' })], { project });
  assert.deepEqual(rows.map(item => [item.label, item.rows.map(row => `${row.depth}${row.task.id}`)]),
    [['準備', ['04']], ['一期', ['01', '15']], ['マイルストーンなし', ['02', '03']]]);
  assert.deepEqual(core.ganttRows([task({ assignee: '' }), task({ assignee: '佐藤' })], { group: 'assignee' }).map(item => item.label), ['佐藤', '担当者なし']);
  assert.deepEqual(core.ganttRows([task({ status: '対応中' }), task({ status: '旧状態' }), task({ status: '未着手' })], { group: 'status', statuses: ['未着手', '対応中'] }).map(item => item.label), ['未着手', '対応中', '旧状態']);
});

test('棒の範囲と移動は、決めていない開始日を勝手に作らない', () => {
  assert.equal(core.barRange(task()), null);
  assert.deepEqual(core.barRange(task({ due: '2027-01-20' })), { start: '2027-01-20', end: '2027-01-20', guessed: true });
  const planned = task({ startDate: '2027-01-18', due: '2027-01-20' });
  assert.deepEqual(core.moveBar(planned, 'move', 2), { startDate: '2027-01-20', dueDate: '2027-01-22' });
  assert.deepEqual(core.moveBar(planned, 'start', 3), null);
  assert.deepEqual(core.moveBar(planned, 'end', -2), { startDate: '2027-01-18', dueDate: '2027-01-18' });
  assert.deepEqual(core.moveBar(task({ due: '2027-01-20' }), 'move', -1), { startDate: '', dueDate: '2027-01-19' });
  assert.deepEqual(core.moveBar(task({ due: '2027-01-20' }), 'end', 2), { startDate: '2027-01-20', dueDate: '2027-01-22' });
  assert.equal(core.moveBar(planned, 'move', 0), null);
});

test('表示期間は今日を必ず含み、長すぎる計画は絞る', () => {
  const short = core.ganttRange([task({ due: '2027-01-16' })], TODAY);
  assert.ok(short.from <= TODAY && short.to >= '2027-01-23' && short.days >= 28);
  const long = core.ganttRange([task({ due: '2020-01-01' }), task({ due: '2030-01-01' })], TODAY);
  assert.ok(long.days <= 402 && long.from <= TODAY && long.to >= TODAY);
});
