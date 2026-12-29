import test from 'node:test';
import assert from 'node:assert/strict';
import '../notice-list-core.js';

const { groupRows, groupText, laterTimes, dueNotices, nextDueCheck } = globalThis.WorkBoardNoticeListCore;
const at = value => new Date(value).getTime();
const row = (id, type, targetId, createdAt, more = {}) => ({ id, type, label: type, targetId, createdAt, readAt: 0, notification: true, actor: '佐藤', ...more });

test('同じタスクの未読だけを1行にまとめ、未読の合計は変わらない', () => {
  const rows = [row('a', 'comment', 't1', 9), row('b', 'mention', 't1', 8), row('c', 'comment', 't1', 7, { actor: '田中' }), row('d', 'assign', 't2', 6), row('e', 'comment', 't1', 5, { readAt: 1 })];
  const grouped = groupRows(rows);
  assert.deepEqual(grouped.map(item => item.id), ['group:t1', 'b', 'd', 'e']);
  assert.deepEqual(grouped[0].members.map(item => item.id), ['a', 'c']);
  assert.equal(grouped[0].actor, '佐藤、田中');
  assert.equal(grouped.flatMap(item => item.members || [item]).filter(item => !item.readAt).length, 4);
});
test('対象のないお知らせと、未読が1件だけのものはまとめない', () => {
  const rows = [row('a', 'comment', '', 3), row('b', 'comment', '', 2), row('c', 'comment', 't1', 1)];
  assert.deepEqual(groupRows(rows), rows);
});
test('内訳は多い順に出す', () => {
  assert.equal(groupText([{ label: '担当依頼' }, { label: 'コメント' }, { label: 'コメント' }]), 'コメント2件、担当依頼1件');
});
test('あとで確認の時刻は、月曜に選んでも7日後の月曜になる', () => {
  // 2026-12-28 は月曜日、2027-01-03 は日曜日。
  assert.deepEqual(laterTimes(at('2026-12-28T10:00:00')).map(item => item.at), [at('2026-12-28T11:00:00'), at('2026-12-29T09:00:00'), at('2027-01-04T09:00:00')]);
  assert.equal(laterTimes(at('2027-01-03T10:00:00'))[2].at, at('2027-01-04T09:00:00'));
});
const times = { evening: '17:00', morning: '08:30' };
const task = (title, dueDate, more = {}) => ({ title, dueDate, dueTime: '', assignee: '田中', completed: false, ...more });
test('期限は、朝に当日分、夕方に翌日分を、担当分だけまとめる', () => {
  const tasks = [task('A', '2026-12-28'), task('B', '2026-12-29'), task('C', '2026-12-29', { dueTime: '10:00' }), task('他の人', '2026-12-29', { assignee: '佐藤' }), task('済み', '2026-12-28', { completed: true })];
  const list = time => dueNotices({ tasks, me: '田中', now: at(`2026-12-28T${time}:00`), times });
  assert.deepEqual(list('08:29'), []);
  assert.deepEqual(list('08:30').map(item => item.title), ['今日が期限のタスクが1件あります']);
  const evening = list('17:00');
  assert.deepEqual(evening.map(item => [item.key, item.note]), [['due:morning:2026-12-28', 'A'], ['due:evening:2026-12-28', '10:00 C、B']]);
  assert.equal(list('23:00')[1].key, evening[1].key, '同じ日は同じ目印なので、2回鳴らない');
  assert.equal(evening[1].until, at('2026-12-29T00:00:00'));
});
test('知らせる時刻より後に作ったタスクでは、作った直後に鳴らない', () => {
  const list = createdAt => dueNotices({ tasks: [task('A', '2026-12-28', { createdAt: at(createdAt) })], me: '田中', now: at('2026-12-28T14:00:00'), times });
  assert.deepEqual(list('2026-12-28T13:59:00'), []);
  assert.equal(list('2026-12-28T08:00:00').length, 1);
});
test('4件目からは件数だけを出す', () => {
  const [notice] = dueNotices({ tasks: ['A', 'B', 'C', 'D', 'E'].map(title => task(title, '2026-12-28')), me: '田中', now: at('2026-12-28T09:00:00'), times });
  assert.equal(notice.note, 'A、B、C、ほか2件');
});
test('次に確かめる時刻は、朝、夕方、日付の変わり目の順', () => {
  assert.deepEqual(['07:00', '09:00', '18:00'].map(time => nextDueCheck(at(`2026-12-28T${time}:00`), times)), [at('2026-12-28T08:30:00'), at('2026-12-28T17:00:00'), at('2026-12-29T00:00:00')]);
});
