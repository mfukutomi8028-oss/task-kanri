import test from 'node:test';
import assert from 'node:assert/strict';
import '../day-focus-core.js';
const core = globalThis.WorkBoardDayFocus, TODAY = '2030-01-09';

test('ToDo：期限のないものの並びは変えず、過ぎたものと今日のものだけを上に出す', () => {
  const list = [{ id: 'a' }, { id: 'b', due: '2030-02-01' }, { id: 'c', due: TODAY }, { id: 'd' }, { id: 'e', due: '2030-01-07' }];
  assert.deepEqual(core.orderTodos(list, TODAY).map(item => item.id), ['e', 'c', 'a', 'b', 'd']);
  assert.deepEqual(core.orderTodos([{ id: 'x' }, { id: 'y' }], TODAY).map(item => item.id), ['x', 'y']);
});
test('ToDo：「あとで」は、その日になったら戻る。日付が読めないときは隠さない', () => {
  assert.equal(core.isLater({ later: '2030-01-10' }, TODAY), true);
  assert.equal(core.isLater({ later: '2030-01-10' }, '2030-01-10'), false);
  assert.equal(core.isLater({ later: 'いつか' }, TODAY), false);
  assert.equal(core.isLater({ later: '2030-01-10', done: true }, TODAY), false);
});
test('今日やること：終えたものと別のボードのものは出さず、昨日の残りを分ける', () => {
  const picks = core.normalizePicks({ a: { kind: 'tasks', id: 't1', room: 'r', order: 2, date: TODAY }, b: { kind: 'todos', id: 'd1', order: 1, date: TODAY }, c: { kind: 'tasks', id: 't2', room: 'r', order: 1, date: '2030-01-08' },
    d: { kind: 'tasks', id: 't3', room: 'other', order: 1, date: TODAY }, e: { kind: 'tasks', id: 'done', room: 'r', order: 1, date: TODAY }, bad: { kind: 'x', id: 'x', date: TODAY } });
  const result = core.splitPicks(picks, { today: TODAY, room: 'r', find: (kind, id) => id === 'done' ? null : { id } });
  assert.deepEqual(result.today.map(item => item.id), ['d1', 't1']);
  assert.deepEqual(result.left.map(item => item.id), ['t2']);
  assert.equal(Object.values(core.addChanges(picks, { kind: 'tasks', room: 'r', id: 'new' }, TODAY))[0].order, 3);
  const moved = core.moveChanges(result.today, 'a', -1);
  assert.deepEqual([moved.a.order, moved.b.order], [1, 2]);
  assert.equal(core.moveChanges(result.today, 'b', -1), null);
  assert.doesNotMatch(core.keyOf({ kind: 'tasks', room: 'a.b/c', id: '-N$' }), /[.#$/[\]]/);
});
test('まとめ：その日に自分が終えたものと、出た予定だけを数える', () => {
  const at = (day, hour) => new Date(`${day}T${hour}:00`).getTime();
  const summary = core.daySummary({ day: TODAY, now: at(TODAY, '17'), me: '担当A', everyone: ['全員'], clock: item => item.startAt.slice(11, 16),
    tasks: [{ id: '1', title: '交換', completed: true, completedAt: at(TODAY, '10'), assignee: '担当A' }, { id: '2', title: '昨日', completed: true, completedAt: at('2030-01-08', '23'), assignee: '担当A' },
      { id: '3', title: 'ほかの人', completed: true, completedAt: at(TODAY, '11'), assignee: '担当B' }, { id: '4', title: '明日まで', completed: false, dueDate: '2030-01-10', assignee: '担当A' }],
    todos: [{ text: '電話', completed: true, completedAt: at(TODAY, '9') }],
    schedules: [{ title: '朝会', startAt: `${TODAY}T09:00`, endAt: `${TODAY}T09:30`, assignee: '全員' }, { title: 'これから', startAt: `${TODAY}T18:00`, endAt: `${TODAY}T19:00`, assignee: '担当A' }],
    logs: [{ task: '1', date: TODAY, minutes: 30 }, { task: '1', date: TODAY, minutes: 15 }] });
  const words = key => summary[key].map(item => item.text);
  assert.deepEqual([words('tasks'), words('events'), summary.hours, words('next')], [['交換'], ['09:00 朝会'], [{ text: '交換', minutes: 45 }], ['明日まで']]);
  const { tasks, hours, next } = summary, text = core.summaryText(TODAY, { tasks, hours, next: next.slice(1) }, value => `${value}分`);
  assert.equal(text, '1月9日（水）の業務報告\n\n■ 終えたタスク（1件）\n・交換\n\n■ 作業した時間（合計 45分）\n・交換：45分\n\n■ 次の日が期限のタスク（0件）\nなし');
});
