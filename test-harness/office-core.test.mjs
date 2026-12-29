// 掲示板・点検表・申請の計算。
import test from 'node:test';
import assert from 'node:assert/strict';
import '../office-core.js';
const core = globalThis.WorkBoardOfficeCore;

test('掲示は終わりの日まで載り、読んだあとに変わると未読へ戻る', () => {
  const item = { id: 'a', uid: 'boss', title: '休み', body: '本文', at: 1, updatedAt: 100, until: '2026-12-31' };
  assert.equal(core.posted(item, '2026-12-31'), true);
  assert.equal(core.posted(item, '2027-01-01'), false);
  assert.equal(core.hasRead(item, { a: { u: 100 } }, 'u'), true);
  assert.equal(core.hasRead({ ...item, updatedAt: 101 }, { a: { u: 100 } }, 'u'), false);
  assert.deepEqual(core.readers(item, { a: { u: 100 } }, [{ uid: 'boss' }, { uid: 'u' }, { uid: 'v' }]), { read: [{ uid: 'u' }], left: [{ uid: 'v' }] });
});
test('点検の回：週は月曜から、平日は土日と祝日を除く', () => {
  assert.equal(core.periodOf('week', '2027-01-03'), '2026-12-28');
  assert.equal(core.periodOf('week', '2027-01-04'), '2027-01-04');
  assert.equal(core.lastDay('month', '2028-02'), '2028-02-29');
  assert.equal(core.lastDay('week', '2026-12-28'), '2027-01-03');
  assert.deepEqual(core.periods('weekday', '2026-12-31', '2027-01-05', day => day === '2027-01-01'), ['2026-12-31', '2027-01-04', '2027-01-05']);
  assert.deepEqual(core.periods('month', '2026-11-20', '2027-01-02'), ['2026-11', '2026-12', '2027-01']);
});
test('点検表の抜けは過ぎた回だけに付き、後から付けた記録が分かる', () => {
  const sheet = { cycle: 'day', start: '2026-12-02', items: JSON.stringify([{ id: 'a', text: '鍵' }, { id: 'b', text: '電源', from: '2026-12-04' }]) };
  const at = day => new Date(`${day}T10:00:00`).getTime();
  const view = core.table(sheet, { '2026-12-02': { a: { result: 'ok', at: at('2026-12-02') } }, '2026-12-03': { a: { result: 'ng', at: at('2026-12-05') } } }, '2026-12-01', '2026-12-31', '2026-12-05');
  assert.deepEqual(view.columns, ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  assert.deepEqual(view.lines[0].cells.map(cell => cell.state), ['ok', 'ng', 'missed', 'open']);
  assert.equal(view.lines[0].cells[1].late, true);
  assert.deepEqual(view.lines[1].cells.map(cell => cell.state), ['none', 'none', 'missed', 'open']);
  assert.deepEqual(view.missed, ['2026-12-04']);
  assert.deepEqual(core.progress(sheet, '2026-12-05', { a: { result: 'ng' } }), { total: 2, done: 1, left: 1, bad: 1 });
  assert.deepEqual(core.table({ ...sheet, stopped: '2026-12-03' }, {}, '2026-12-01', '2026-12-31', '2026-12-05').columns, ['2026-12-02', '2026-12-03']);
});
test('点検の項目を書き直しても、前の項目は前の回に残る', () => {
  let count = 0;
  const next = () => `n${count += 1}`, first = core.revise([], ['鍵', '電源', '鍵', ' '], '2026-12-01', next);
  assert.deepEqual(first, [{ id: 'n1', text: '鍵' }, { id: 'n2', text: '電源' }]);
  const second = core.revise(first, ['窓', '鍵'], '2026-12-10', next), sheet = { items: JSON.stringify(second) };
  assert.deepEqual(core.itemsIn(sheet, '2026-12-09').map(item => item.text), ['電源', '鍵']);
  assert.deepEqual(core.itemsIn(sheet, '2026-12-10').map(item => item.text), ['窓', '鍵']);
  // 同じ日に足して消した項目は残さない。
  assert.equal(core.revise(second, ['鍵'], '2026-12-10', next).some(item => item.text === '窓'), false);
});
test('再開した点検表は、休んでいた間を抜けに数えない', () => {
  let count = 0;
  const sheet = { cycle: 'day', start: '2026-12-01', stopped: '2026-12-02', items: JSON.stringify([{ id: 'a', text: '鍵' }]) };
  const items = core.restart(sheet, '2026-12-10', () => `n${count += 1}`), view = core.table({ ...sheet, stopped: undefined, items: JSON.stringify(items) }, {}, '2026-12-01', '2026-12-31', '2026-12-11');
  assert.deepEqual(view.missed, ['2026-12-01', '2026-12-02', '2026-12-10']);
  assert.deepEqual(core.restart({ ...sheet, stopped: '2026-12-10' }, '2026-12-10', () => 'x'), [{ id: 'a', text: '鍵' }]);
});
test('申請は順番に進み、出した人自身の順番を飛ばす', () => {
  const steps = { 1: { uid: 'a', name: '課長' }, 2: { uid: 'b', name: '部長' }, 3: { uid: 'c', name: '院長' } };
  assert.equal(core.nextStatus(steps, 'u'), 'step1');
  assert.equal(core.nextStatus(steps, 'a'), 'step2');
  assert.equal(core.nextStatus(steps, 'b', 1), 'step3');
  assert.equal(core.nextStatus({ 1: steps[1] }, 'a'), 'done');
  const item = { uid: 'u', steps, round: 2, status: 'step2', decisions: { '1-1': { result: 'return', at: 1 }, '2-1': { result: 'ok', at: 2 } } };
  assert.equal(core.isTurn(item, 'b'), true);
  assert.equal(core.isTurn(item, 'a'), false);
  assert.deepEqual([core.afterDecision(item, 'ok'), core.afterDecision(item, 'return'), core.afterDecision(item, 'reject')], ['step3', 'returned', 'rejected']);
  assert.deepEqual(core.route(item).map(entry => [entry.name, entry.decision?.result || '', entry.now]), [['課長', 'ok', false], ['部長', '', true], ['院長', '', false]]);
});
