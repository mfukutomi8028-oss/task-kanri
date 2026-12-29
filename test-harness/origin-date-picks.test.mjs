import test from 'node:test';
import assert from 'node:assert/strict';
import '../origin-date-picks.js';

const { dateFor } = globalThis.WorkBoardOriginDatePicks;
test('早選びは、月末・年末・うるう年・月曜でも正しい日を返す', () => {
  const cases = [
    ['tomorrow', '2028-02-28', '2028-02-29'], ['tomorrow', '2030-12-31', '2031-01-01'], ['three', '2030-02-27', '2030-03-02'],
    ['month-end', '2028-02-10', '2028-02-29'], ['month-end', '2030-01-31', '2030-01-31'],
    ['monday', '2030-01-07', '2030-01-14'], ['monday', '2030-01-06', '2030-01-07'], ['monday', '2030-01-08', '2030-01-14'],
    ['today', '2030-01-08', '2030-01-08'], ['none', '2030-01-08', '']
  ];
  for (const [key, today, expected] of cases) assert.equal(dateFor(key, today), expected, `${key} ${today}`);
});
