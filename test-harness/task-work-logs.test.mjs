import test from 'node:test';
import assert from 'node:assert/strict';
import '../task-work-logs.js';

const logs = globalThis.WorkBoardTaskWorkLogs;

test('いろいろな書き方の時間を分にし、読めない値は記録しない', () => {
  const cases = { '1.5': 90, '１．５': 90, '.25': 15, '1:30': 90, '0:05': 5, '1時間半': 90, '1時間30分': 90, '2時間': 120, '90分': 90, '45 分': 45, '1h30m': 90, '1.5h': 90, '24': 1440 };
  for (const [text, minutes] of Object.entries(cases)) assert.equal(logs.parse(text), minutes, text);
  for (const text of ['', '0', '-1', '25', '90', '1:75', '1441分', '午後', null]) assert.equal(logs.parse(text), 0, String(text));
  assert.deepEqual([5, 60, 90, 1440, 59].map(logs.text), ['5分', '1時間', '1時間30分', '24時間', '59分']);
});

test('日・週と人ごとに集計し、壊れた記録は数えない', () => {
  const row = (task, by, date, minutes) => ({ task, uid: by, by, date, minutes, createdAt: 1, updatedAt: 1 });
  const list = logs.listOf({ a: row('t1', '山田', '2027-01-15', 30), b: row('t2', '佐藤', '2027-01-15', 60), c: row('t1', '山田', '2027-01-18', 45),
    d: row('t1', '山田', '2027-13-01', 45), e: row('t1', '山田', '2027-01-15', 1.5), f: null });
  assert.deepEqual(list.map(log => log.id), ['c', 'a', 'b']);
  const daily = logs.summarize(list);
  assert.deepEqual([daily.total, daily.people, daily.tasks], [135, [['山田', 75], ['佐藤', 60]], [['t1', 75], ['t2', 60]]]);
  assert.deepEqual(daily.rows.map(item => [item.key, item.total]), [['2027-01-15', 90], ['2027-01-18', 45]]);
  assert.deepEqual(logs.summarize(list, { step: 'week' }).rows.map(item => item.key), ['2027-01-11', '2027-01-18']);
});
