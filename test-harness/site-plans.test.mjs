import test from 'node:test';
import assert from 'node:assert/strict';
import '../company-core.js';
import '../office-core.js';
import '../routine-core.js';
import '../site-plans.js';
import '../site-usage.js';
import '../origin-news.js';
const plans = globalThis.WorkBoardSitePlans, features = globalThis.WorkBoardRoutineCore.FEATURES;
const checked = (...off) => Object.fromEntries(Object.keys(features).filter(key => !off.includes(key)).map(key => [`use-${key}`, '1']));

test('プランは、外した機能だけを残し、同じ名前と範囲の外の数を断る', () => {
  const values = { name: ' 標準 ', seats: '30', departments: '10', guests: '0', ...checked('bookings') }, saved = plans.list({ a: { name: '標準', seats: 30, departments: 10 }, b: { name: 'お試し', seats: 5, departments: 1 } });
  assert.deepEqual(saved.map(item => item.id), ['b', 'a']);
  assert.deepEqual(plans.read(values, [], '').plan, { name: '標準', seats: 30, departments: 10, off: { bookings: true } });
  assert.equal(plans.read({ ...values, guests: '3' }, [], '').plan.guests, 3);
  assert.match(plans.read(values, saved, '').problem, /同じ名前/);
  assert.equal(plans.read(values, saved, 'a').problem, '');
  for (const change of [{ name: ' ' }, { seats: '0' }, { seats: '1.5' }, { departments: '-1' }, { guests: '101' }]) assert.ok(plans.read({ ...values, ...change }, [], '').problem);
  assert.equal(plans.text({ label: '標準', seats: 30, departments: 10, off: { bookings: true } }), '標準：30人・10部署・機能の制限あり');
  assert.equal(plans.featureText({}), 'すべての機能');
});
test('月末の人数のCSVに、プランの名前が入る', () => {
  const [head, row] = globalThis.WorkBoardSiteUsage.csv('2027-01', [{ name: '合成', company_id: 'b-1', plan: '=標準', people: 2, seat_limit: 5, departments: 0, department_limit: 1, state: 'active', measured_on: '2027-01-31' }]).split('\r\n');
  assert.equal(head.split(',')[3], 'プラン'); assert.equal(row.split(',')[3], "'=標準");
});
test('変わったことは、読んでいない版だけを、登録した日より後のものに限って知らせる', () => {
  const { unread, NEWS } = globalThis.WorkBoardOriginNews, news = [{ no: 3, day: '2027-01-10' }, { no: 2, day: '2027-01-05' }, { no: 1, day: '2027-01-01' }], numbers = (...args) => unread(news, ...args).map(item => item.no);
  assert.deepEqual(numbers(0, 0), [3, 2, 1]); assert.deepEqual(numbers(2, 0), [3]);
  assert.deepEqual(numbers(0, new Date(2027, 0, 5, 10).getTime()), [3], '登録した日の版は知らせない');
  assert.deepEqual(NEWS.map(item => item.no), NEWS.map(item => item.no).sort((a, b) => b - a), '新しい順に並べる');
});
