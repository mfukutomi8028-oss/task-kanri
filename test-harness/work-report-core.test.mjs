import test from 'node:test';
import assert from 'node:assert/strict';
import '../work-report-core.js';

const report = globalThis.WorkBoardReportCore;
const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const task = overrides => ({ id: 'x', title: '件名', status: '対応中', completed: false, completedAt: 0, createdAt: 0,
  dueDate: '', dueTime: '', assignee: '山田', category: '機器', requester: '', ...overrides });

test('periods start on Monday, the first of the month and the quarter, across years and leap days', () => {
  const now = at(2028, 3, 1, 12);
  assert.equal(report.periodRange('month', -1, now).to - report.periodRange('month', -1, now).from, 29 * 86400000);
  assert.deepEqual([report.periodRange('week', 0, at(2027, 1, 3)).from, report.periodRange('week', 0, at(2027, 1, 3)).to],
    [at(2026, 12, 28), at(2027, 1, 4)], 'Sunday belongs to the week that began on Monday');
  const quarter = report.periodRange('quarter', -1, now);
  assert.deepEqual([quarter.from, quarter.to, quarter.label], [at(2027, 10, 1), at(2028, 1, 1), '2027年10〜12月']);
});

test('a running period is compared with the same elapsed time, a finished one with the whole previous period', () => {
  const now = at(2026, 3, 31, 9);
  assert.equal(report.comparisonRange('month', 0, now).to, at(2026, 3, 1), 'never runs past the shorter previous month');
  assert.equal(report.comparisonRange('month', 0, at(2026, 3, 10, 9)).to, at(2026, 2, 10, 9));
  assert.equal(report.comparisonRange('month', -1, now).to, at(2026, 2, 1));
});

test('counts period boundaries, deadlines and the median from completed work only', () => {
  const now = at(2026, 6, 20, 12);
  const data = report.build([
    task({ id: 'a', createdAt: at(2026, 6, 1), completed: true, completedAt: at(2026, 6, 3), dueDate: '2026-06-03', dueTime: '00:00' }),
    task({ id: 'b', createdAt: at(2026, 5, 31, 23, 59), completed: true, completedAt: at(2026, 6, 10), dueDate: '2026-06-09' }),
    task({ id: 'c', createdAt: at(2026, 6, 2), completed: true, completedAt: at(2026, 6, 6) }),
    task({ id: 'd', completed: true, completedAt: 0 }),
    task({ id: 'e', createdAt: at(2026, 6, 5), dueDate: '2026-06-20' }),
    task({ id: 'f', createdAt: at(2026, 6, 5), dueDate: '2026-06-20', dueTime: '11:59', category: '' }),
    task({ id: 'g', createdAt: at(2026, 7, 1) })
  ], { unit: 'month', now });
  assert.deepEqual(data.completed.map(item => item.id), ['b', 'c', 'a']);
  assert.deepEqual(data.created.map(item => item.id), ['a', 'c', 'e', 'f']);
  assert.deepEqual([data.onTime, data.withDeadline, data.onTimeRate], [1, 2, 0.5]);
  assert.equal(data.medianDays, 4);
  assert.deepEqual(data.overdue.map(item => item.id), ['f'], 'a date without a time stays valid until the end of the day');
  assert.equal(data.undatedCompleted, 1);
  assert.equal(data.byCategory.find(row => row.name === '未設定').overdue, 1);
  assert.equal(data.buckets.reduce((sum, bucket) => sum + bucket.created, 0), data.created.length);
  assert.equal(data.buckets.reduce((sum, bucket) => sum + bucket.completed, 0), data.completed.length);
});

test('filters by assignee and writes a report text without inventing rates for empty periods', () => {
  const now = at(2026, 6, 20);
  const data = report.build([task({ assignee: '佐藤', createdAt: at(2026, 6, 2) })], { unit: 'month', assignee: '山田', now });
  assert.equal(data.created.length, 0);
  const text = report.toText(data);
  assert.match(text, /^【業務報告】2026年6月（6\/1〜6\/30）\n担当：山田/);
  assert.match(text, /期限内完了率：—\n/);
  const many = report.build(Array.from({ length: 12 }, (_, i) => task({ id: `${i}`, title: `業務${i}`, completed: true,
    createdAt: at(2026, 6, 1), completedAt: at(2026, 6, 2) })), { now });
  assert.match(report.toText(many), /・ほか2件/);
});
