import test from 'node:test';
import assert from 'node:assert/strict';
import '../calendar-layout-core.js';

const core = globalThis.WorkBoardCalendarLayout;
const event = (id, startAt, endAt, assignee = 'A') => ({ id, startAt, endAt, assignee });
const span = item => ({ item, span: core.period(item) });

test('以前の終日の予定と複数日の予定を見分ける', () => {
  const read = (a, b) => { const { first, last, allDay } = core.period(event('x', a, b)); return [first, last, allDay]; };
  assert.deepEqual(read('2030-01-05T00:00', '2030-01-05T23:59'), ['2030-01-05', '2030-01-05', true]);
  assert.deepEqual(read('2030-01-05T00:00', '2030-01-07T00:00'), ['2030-01-05', '2030-01-06', true]);
  assert.deepEqual(read('2030-01-05T22:00', '2030-01-06T00:00'), ['2030-01-05', '2030-01-05', false]);
  assert.deepEqual(read('2030-01-05T22:00', '2030-01-06T02:00'), ['2030-01-05', '2030-01-06', false]);
  assert.equal(core.period(event('x', '', '')), null);
});
test('月の表は、4週から6週まで月の全部の日を含む', () => {
  for (const [day, count, first, last] of [['2027-02-10', 4, '2027-02-01', '2027-02-28'], ['2030-01-31', 5, '2029-12-31', '2030-02-03'], ['2030-09-01', 6, '2030-08-26', '2030-10-06']]) {
    const weeks = core.monthWeeks(day);
    assert.deepEqual([weeks.length, weeks[0][0], weeks.at(-1)[6]], [count, first, last]);
  }
  assert.equal(core.shiftMonth('2030-01-31', 1), '2030-02-28');
  assert.equal(core.shiftMonth('2030-01-31', -1), '2029-12-31');
});
test('週をまたぐ帯は、週ごとに切って同じ段に重ねない', () => {
  const days = core.monthWeeks('2030-01-10')[1], rows = [
    ['a', '2030-01-05', '2030-01-08', true], ['b', '2030-01-08', '2030-01-20', true], ['c', '2030-01-07', '2030-01-07', false], ['d', '2030-01-09', '2030-01-09', false], ['z', '2030-01-20', '2030-01-20', false]
  ].map(([order, first, last, bar]) => ({ order, first, last, bar }));
  const placed = core.lanes(days, rows).map(({ order, column, endColumn, lane, before, after }) => [order, column, endColumn, lane, before, after]);
  assert.deepEqual(placed, [['a', 0, 1, 0, true, false], ['b', 1, 6, 1, false, true], ['c', 0, 0, 1, false, false], ['d', 2, 2, 0, false, false]]);
});
test('同じ時間の5件は横に並び、離れた予定は幅いっぱいになる', () => {
  const five = [1, 2, 3, 4, 5].map(n => event(`e${n}`, '2030-01-05T10:00', '2030-01-05T11:00'));
  const placed = core.dayColumns('2030-01-05', [...five, event('late', '2030-01-05T11:00', '2030-01-05T11:15'), event('next', '2030-01-05T11:15', '2030-01-05T12:00'), event('night', '2030-01-05T23:00', '2030-01-06T01:00')].map(span));
  assert.deepEqual(placed.slice(0, 5).map(item => [item.column, item.columns]), [0, 1, 2, 3, 4].map(n => [n, 5]));
  // 15分の予定は読める高さで描くため、すぐ後の予定とは横に並べる。
  assert.deepEqual(placed.slice(5, 7).map(item => [item.column, item.columns]), [[0, 2], [1, 2]]);
  assert.deepEqual([placed[7].columns, placed[7].bottom, placed[7].after], [1, 1440, true]);
  assert.deepEqual(core.dayColumns('2030-01-06', [event('night', '2030-01-05T23:00', '2030-01-06T01:00')].map(span)).map(item => [item.top, item.bottom, item.before]), [[0, 60, true]]);
});
test('続けて入る予定は重なりとせず、本人の予定だけを調べる', () => {
  const items = [event('a', '2030-01-05T09:00', '2030-01-05T10:00'), event('b', '2030-01-05T10:30', '2030-01-05T11:30'), event('c', '2030-01-05T10:00', '2030-01-05T11:00', 'B')];
  assert.deepEqual(core.clashes({ startAt: '2030-01-05T10:00', endAt: '2030-01-05T11:00', assignee: 'A' }, items).map(item => item.id), ['b']);
  assert.deepEqual(core.clashes({ id: 'b', startAt: '2030-01-05T10:00', endAt: '2030-01-05T11:00', assignee: 'A' }, items), []);
});
test('空き時間は全員の予定を避け、終日の予定がある日を外し、なければ空を返す', () => {
  const items = [event('a', '2030-01-07T09:00', '2030-01-07T16:00'), event('b', '2030-01-08T00:00', '2030-01-08T23:59', '全員'), event('c', '2030-01-09T09:00', '2030-01-09T10:00', 'B')];
  const ask = { people: ['A', 'B'], length: 60, from: '2030-01-05', to: '2030-01-09', open: 540, close: 1020, items, skip: day => [0, 6].includes(core.parse(day).getDay()) };
  assert.deepEqual(core.freeSlots(ask).map(slot => slot.startAt), ['2030-01-07T16:00', '2030-01-09T10:00', '2030-01-09T11:00']);
  assert.deepEqual(core.freeSlots({ ...ask, to: '2030-01-08', length: 120 }), []);
  assert.deepEqual(core.freeSlots({ ...ask, people: ['C'], from: '2030-01-07', to: '2030-01-07', now: core.parse('2030-01-07').setMinutes(15 * 60 + 10) }).map(slot => slot.startAt), ['2030-01-07T15:30']);
});
