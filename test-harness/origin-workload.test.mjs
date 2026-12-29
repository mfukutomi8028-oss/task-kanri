import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-core.js';
import '../origin-workload.js';

const { build } = globalThis.WorkBoardOriginWorkload, core = globalThis.WorkBoardProjectCore;
const TODAY = '2027-01-13'; // 水曜
const task = values => ({ id: 'a', completed: false, assignee: '山田', due: '2027-01-15', startDate: '', estimate: 0, actual: 0, ...values });
const cells = (tasks, options = {}) => { const data = build(tasks, { today: TODAY, ...options }); return Object.fromEntries(data.rows.map(row => [row.name, row.cells])); };

test('残りの時間を、今日から期限までの働く日に分ける', () => {
  const row = cells([task({ startDate: '2027-01-04', due: '2027-01-19', estimate: 12, actual: 2 })]).山田;
  // 水木金と月火の5日に10時間
  assert.deepEqual([row['2027-01-11'].hours, row['2027-01-18'].hours, row['2027-01-25'].count], [6, 4, 0]);
  const off = cells([task({ startDate: '2027-01-13', due: '2027-01-19', estimate: 10 })], { isHoliday: date => date === '2027-01-18' }).山田;
  assert.deepEqual([off['2027-01-11'].hours, off['2027-01-18'].hours], [7.5, 2.5]);
  assert.equal(cells([task({ due: '2027-01-17', estimate: 3 })]).山田['2027-01-11'].hours, 3, '休みの日だけの期限も失わない');
});

test('時間の無いタスク・期限超過・期限なし・完了を分けて数える', () => {
  const row = cells([task({ id: 'a' }), task({ id: 'b', estimate: 2, actual: 2 }), task({ id: 'c', estimate: 1 }), task({ id: 'd', due: '2027-01-12', estimate: 4 }),
    task({ id: 'e', due: '', estimate: 5 }), task({ id: 'f', completed: true, estimate: 9 }), task({ id: 'g', assignee: '' })]);
  const week = row.山田['2027-01-11'];
  assert.deepEqual([week.hours, week.count, week.unknown], [1, 3, 2]);
  assert.deepEqual([row.山田.late.hours, row.山田.none.hours, row[''].none.count, row['']['2027-01-11'].unknown], [4, 5, 0, 1]);
});

test('使える時間は決めた人だけに働き、祝日と過ぎた日の分を減らす', () => {
  const data = build([task({ estimate: 20 }), task({ id: 'b', assignee: '佐藤', estimate: 90 })], { today: TODAY, people: ['山田', '佐藤'], weekHours: [{ name: '山田', hours: 30 }] });
  const [yamada, sato] = data.rows.map(row => row.cells['2027-01-11']);
  assert.deepEqual([yamada.capacity, yamada.over, sato.capacity, sato.over], [18, 2, null, 0]);
  assert.deepEqual(core.normalizeWeekHours([{ name: ' 山田 ', hours: '32.1' }, { name: '佐藤', hours: 0 }, { name: '', hours: 3 }, { name: '鈴木', hours: 900 }]),
    [{ name: '山田', hours: 32 }, { name: '鈴木', hours: 100 }]);
});
