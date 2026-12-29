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

test('親子は孫まで。それより深い子・親がいない子・循環は独立したタスクになる', () => {
  const tasks = [task({ id: 'p1' }), task({ id: 'c1', parentId: 'p1' }), task({ id: 'g', parentId: 'c1' }), task({ id: 'deep', parentId: 'g' }),
    task({ id: 'lost', parentId: 'none' }), task({ id: 'x', parentId: 'y' }), task({ id: 'y', parentId: 'x' })];
  const tree = core.buildTree(tasks);
  assert.deepEqual(tree.roots.map(item => item.id), ['p1', 'deep', 'lost', 'x', 'y']);
  assert.deepEqual(tree.childrenOf('p1').map(item => item.id), ['c1']);
  assert.deepEqual(tree.descendantsOf('p1').map(item => item.id), ['c1', 'g']);
  assert.deepEqual([tree.depthOf(tasks[0]), tree.depthOf(tasks[2]), tree.heightOf('p1'), tree.heightOf('g')], [0, 2, 2, 0]);
  assert.equal(core.canBeParent(tasks[0], tasks[4], tasks), false, '孫まで持つタスクは、別のタスクの子にできない');
  assert.equal(core.canBeParent(tasks[1], tasks[4], tasks), true, '子だけを持つタスクは、別のタスクの子にできる');
  assert.equal(core.canBeParent(tasks[0], tasks[2], tasks), false, '自分の孫を親にできない');
  assert.equal(core.canBeParent(task({ id: 'n' }), tasks[2], tasks), false, '孫の下には作れない');
  assert.equal(core.canBeParent(task({ id: 'n' }), tasks[1], tasks), true);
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
  assert.deepEqual(core.ganttRows([task({ assignee: '' }), task({ assignee: '佐藤' })], { group: 'assignee' }).map(item => item.label), ['佐藤', '担当未設定']);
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

test('状態は最初と完了を固定し、間の名前の重なりと数を整える', () => {
  const project = core.normalizeProject({ id: 'p', name: 'x', statuses: [{ name: '業者対応中', color: 'amber' }, { name: '業者対応中' }, { name: '完了' }, { name: '' }] });
  assert.deepEqual(core.statusNames(project), ['未着手', '業者対応中', '完了']);
  assert.equal(core.statusColor(project, '業者対応中'), 'amber');
  assert.equal(core.statusNames(core.normalizeProject({ id: 'p', name: 'x' })), null, '決めていないプロジェクトは共通の状態を使う');
});

test('追加の項目は種類ごとに確かめ、外した選択肢の古い値は残す', () => {
  const project = core.normalizeProject({ id: 'p', name: 'x', fields: { a: { name: '番号', type: 'text', required: true }, b: { name: '場所', type: 'select', options: ['本館'] },
    c: { name: '費用', type: 'number' }, d: { name: '日', type: 'date' }, e: { name: '確認', type: 'check' }, z: { name: '消した', type: 'text', deletedAt: 5 } } });
  const read = (raw, before, options) => core.readFields(project, raw, before, options);
  assert.deepEqual(read({ a: '' }).errors.map(item => item.id), ['a']);
  assert.deepEqual(read({ a: '' }, {}, { checkRequired: false }).errors, []);
  assert.deepEqual(read({ a: ' 1 ', c: '１,５００', d: '2027-02-28', e: 'true' }).values, { a: '1', c: 1500, d: '2027-02-28', e: true });
  assert.deepEqual(read({ a: '1', b: '別館', c: 'x', d: '2027-02-30' }).errors.map(item => item.id), ['b', 'c', 'd']);
  assert.deepEqual(read({ a: '1', b: '別館' }, { b: '別館' }).values, { a: '1', b: '別館' });
  assert.equal(core.fieldWords(project, { a: 'PC-1', c: 1500, z: '見えない' }), 'PC-1 1,500');
  assert.deepEqual(core.fieldTags(project, { a: 'PC-1', b: '本館', e: true }), ['b:本館', 'e:はい']);
});

test('分類の色とテンプレートは、空の設定を残さず、知らない色を捨てる', () => {
  assert.deepEqual(core.normalizeCategoryStyles([{ name: 'PC', color: 'red', template: ' ' }, { name: '印刷', color: 'rose', template: 'a\r\nb' }, null]), [{ name: '印刷', color: 'rose', template: 'a\nb' }]);
  assert.deepEqual(core.normalizeCategoryStyles(undefined), []);
});

test('後ろへずらす対象は前提をたどり、完了・期限なしの先へは広げず、輪があっても止まる', () => {
  const task = (id, values) => ({ id, title: id, due: '2027-01-10', startDate: '', completed: false, ...values });
  const tasks = [task('a'), task('b', { due: '2027-01-12' }), task('c', { due: '2027-01-14' }), task('d', { completed: true }), task('e'), task('f', { due: '' }), task('g'), task('h', { due: '2027-01-11' })];
  // b←a、c←b、d←a（完了）、e←d、f←a（期限なし）、g←f、h は a と b の両方を待つ
  const before = { b: ['a'], c: ['b'], d: ['a'], e: ['d'], f: ['a'], g: ['f'], h: ['a', 'b'] };
  const shift = (delays, links = before) => core.shiftFollowers(tasks, id => links[id] || [], new Map(Object.entries(delays))).map(item => `${item.task.id}:${item.days}`);
  assert.deepEqual(shift({ a: 3 }), ['h:3', 'b:3', 'c:3']);
  assert.deepEqual(shift({ a: 2, b: 5 }), ['h:5', 'c:5'], '長く延びたほうに合わせ、動かした本人は含めない');
  assert.deepEqual(shift({ a: 1 }, { ...before, a: ['c'] }), ['h:1', 'b:1', 'c:1']);
  assert.deepEqual(shift({ c: 1 }), []);
});

test('ガントの注意は、休みをまたいでも正しい日から付く', () => {
  // 2027-01-08 は金曜、11 は成人の日。9〜11 が3連休。
  const isRest = date => ['2027-01-09', '2027-01-10', '2027-01-11'].includes(date);
  const marks = (values, today, before = []) => core.ganttMarks({ id: 't', status: '未着手', completed: false, startDate: '', due: '2027-01-20', ...values }, { today, isRest, before });
  assert.deepEqual(marks({ startDate: '2027-01-08' }, '2027-01-08'), [], '始める日の当日は注意にしない');
  assert.deepEqual(marks({ startDate: '2027-01-08' }, '2027-01-09'), ['start']);
  assert.deepEqual(marks({ startDate: '2027-01-09' }, '2027-01-11'), []);
  assert.deepEqual(marks({ startDate: '2027-01-09' }, '2027-01-12'), [], '休み明けの当日はまだ間に合う');
  assert.deepEqual(marks({ startDate: '2027-01-09' }, '2027-01-13'), ['start']);
  assert.deepEqual(marks({ startDate: '2027-01-08', status: '対応中' }, '2027-01-13'), []);
  assert.deepEqual(marks({ due: '2027-01-12' }, '2027-01-12'), []);
  assert.deepEqual(marks({ due: '2027-01-12' }, '2027-01-13'), ['late']);
  assert.deepEqual(marks({ due: '2027-01-12', completed: true }, '2027-01-13'), []);
  const open = due => [{ id: 'b', due, completed: false }];
  assert.deepEqual(marks({ startDate: '2027-01-18' }, '2027-01-08', open('2027-01-15')), [], '間に合う前提は知らせない');
  assert.deepEqual(marks({ startDate: '2027-01-18' }, '2027-01-08', open('2027-01-18')), ['wait']);
  assert.deepEqual(marks({ startDate: '2027-01-18' }, '2027-01-08', open('2027-01-07')), ['wait'], '前提が遅れている');
  assert.deepEqual(marks({ startDate: '2027-01-08' }, '2027-01-08', open('')), ['wait']);
  assert.deepEqual(marks({ startDate: '2027-01-08' }, '2027-01-08', [{ id: 'b', due: '2027-01-08', completed: true }]), []);
});

test('終えたマイルストーンのグラフは、タスクを移しても過去の線が変わらない', () => {
  const at = day => new Date(`${day}T12:00:00`).getTime();
  const milestone = { name: '第1期', startDate: '2027-01-01', dueDate: '2027-01-10', done: false };
  const tasks = [{ due: '2027-01-03', completed: true, completedAt: at('2027-01-04'), estimate: 2, actual: 3 }, { due: '2027-01-08', completed: false, estimate: 1.5, actual: 1 }, { due: '', completed: true, completedAt: '', estimate: 1, actual: 0 }];
  const before = core.burndown(milestone, tasks, '2027-01-09');
  const result = core.milestoneResult(milestone, tasks, { endedAt: '2027-01-09', movedTo: '第2期', by: '田中' });
  const saved = core.normalizeProject(JSON.parse(JSON.stringify({ id: 'p', name: 'x', milestones: { m: { ...milestone, done: true, result } } }))).milestones.m;
  assert.deepEqual([saved.result.total, saved.result.done, saved.result.moved, saved.result.estimate, saved.result.actual, saved.result.movedTo], [3, 2, 1, 4.5, 4, '第2期']);
  const after = core.burndown(saved, tasks.filter(task => task.completed), '2027-02-20');
  assert.deepEqual(after, before, '残りを移して日がたっても同じ');
  assert.equal(after.points.at(-1).actual, null, '終えた日より後の実績は描かない');
  assert.equal('result' in core.normalizeProject({ id: 'p', name: 'x', milestones: { m: { ...milestone, result } } }).milestones.m, false, '再開すると結果は持たない');
});
