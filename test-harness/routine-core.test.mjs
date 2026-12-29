// 予約・当番表・会議の宿題・台帳の期限・返事の目安・自動のきまりの計算。
import test from 'node:test';
import assert from 'node:assert/strict';
import '../office-core.js';
import '../routine-core.js';
const core = globalThis.WorkBoardRoutineCore;
const at = text => new Date(text).getTime(), newYear = day => day === '2027-01-01';

test('続いた枠を1つの予約にまとめ、重なりは境目を含まない', () => {
  const value = { s18: { id: 'a', title: '朝礼' }, s19: { id: 'a', title: '朝礼' }, s20: { id: 'b', title: '会議' } };
  assert.deepEqual(core.bookings(value).map(item => [item.id, item.from, item.to]), [['a', 18, 20], ['b', 20, 21]]);
  assert.equal(core.clash(value, 16, 18).length, 0);
  assert.equal(core.clash(value, 19, 21).length, 2);
  assert.equal(core.timeOf(48), '24:00'); assert.equal(core.slotAt('09:30'), 19);
  assert.deepEqual(core.weekly('2026-12-29', 3), ['2026-12-29', '2027-01-05', '2027-01-12']);
});
test('当番の日は、平日・土曜・日曜と祝日で分かれる', () => {
  const range = ['2026-12-31', '2027-01-04'];
  assert.deepEqual(core.dutyPeriods('weekday', ...range, newYear), ['2026-12-31', '2027-01-04']);
  assert.deepEqual(core.dutyPeriods('sat', ...range, newYear), ['2027-01-02']);
  assert.deepEqual(core.dutyPeriods('holiday', ...range, newYear), ['2027-01-01', '2027-01-03']);
});
test('空いている回だけを、直前の当番の次の人から埋める', () => {
  const people = ['a', 'b', 'c'].map(uid => ({ uid, name: uid }));
  const next = core.fill(['1', '2', '3', '4'], people, { 2: { uid: 'a' } }, 'b');
  assert.deepEqual(Object.entries(next).map(([key, value]) => [key, value.uid]), [['1', 'c'], ['3', 'b'], ['4', 'c']]);
  assert.equal(core.fill(['1'], people, {}, 'いない人')['1'].uid, 'a');
});
test('前の会議の終わっていない宿題だけを引き継ぐ', () => {
  const before = { id: '1', title: '定例', day: '2026-12-01', homework: JSON.stringify([{ id: 'x', text: '済み', done: true }, { id: 'y', text: '残り' }]) };
  const now = { id: '2', title: '定例', day: '2026-12-15' }, other = { id: '3', title: '別', day: '2026-12-10', homework: '[]' };
  const found = core.carried(now, [now, other, before], item => item.done === true);
  assert.equal(found.meeting.id, '1'); assert.deepEqual(found.items.map(item => item.text), ['残り']);
  assert.equal(core.carried(before, [now, other, before], () => false), null);
});
test('台帳の期限：契約は申し出の期限から、物は保守の14日前から知らせる', () => {
  const contract = { kind: 'contract', end: '2027-03-31', notice: 60 };
  assert.equal(core.nextDeadline(contract, '2026-12-29').day, '2027-01-30');
  assert.equal(core.nextDeadline(contract, '2027-02-01').day, '2027-03-31');
  assert.equal(core.alertOf(contract), '2026-12-31');
  assert.equal(core.isNear(contract, '2026-12-30'), false); assert.equal(core.isNear(contract, '2026-12-31'), true);
  const asset = { kind: 'asset', state: 'use', check: '2027-01-12' };
  assert.equal(core.isNear(asset, '2026-12-28'), false); assert.equal(core.isNear(asset, '2026-12-29'), true); assert.equal(core.isNear(asset, '2027-02-01'), true);
  assert.equal(core.alertOf({ ...asset, state: 'done' }), null);
});
test('返事の目安は、土日と祝日と受付時間の外を数えない', () => {
  const rule = core.promise({ from: '09:00', to: '17:00', days: { '': 1, 急ぎ: 0 } });
  assert.equal(core.replyBy(at('2026-12-31T10:00'), rule, '', newYear), at('2027-01-04T10:00'));
  assert.equal(core.replyBy(at('2026-12-31T18:00'), rule, '急ぎ', newYear), at('2027-01-04T17:00'));
  assert.equal(core.replyBy(at('2027-01-04T07:00'), rule, '', newYear), at('2027-01-05T09:00'));
  assert.equal(core.minutesLeft(at('2026-12-31T16:00'), at('2027-01-04T10:00'), rule, newYear), 120);
  assert.equal(core.promise({ days: {} }), null); assert.equal(core.promise('壊れた値'), null);
});
test('自動のきまりは、状態が変わったときだけ、選んだプロジェクトだけに働く', () => {
  const rules = core.rulesOf({ a: { when: 'status', value: '確認待ち', tell: { 0: 'u' }, at: 1 }, b: { when: 'created', project: 'p1', tell: { 0: 'u' }, at: 2 }, c: { when: '知らない', at: 3 }, d: { when: 'overdue', days: 2, tell: { 0: 'u' }, at: 4 } });
  const ids = (before, next) => core.triggered(rules, before, next).map(rule => rule.id);
  assert.deepEqual(rules.map(rule => rule.id), ['a', 'b', 'd']);
  assert.deepEqual(ids({ status: '対応中' }, { status: '確認待ち' }), ['a']);
  assert.deepEqual(ids({ status: '確認待ち' }, { status: '確認待ち', title: '直した' }), []);
  assert.deepEqual(ids(null, { status: '未着手', projectId: 'p1' }), ['b']);
  assert.deepEqual(ids(null, { status: '未着手', projectId: 'p1', importedAs: 'csv' }), []);
  const tasks = [{ id: 1, due: '2026-12-26' }, { id: 2, due: '2026-12-27' }, { id: 3, due: '2026-12-01', done: true }];
  assert.deepEqual(core.overdue(rules, tasks, '2026-12-29', task => !task.done).map(item => item.task.id), [1]);
});
