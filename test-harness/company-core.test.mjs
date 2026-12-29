import test from 'node:test';
import assert from 'node:assert/strict';
import '../company-core.js';

const core = globalThis.WorkBoardCompanyCore, path = id => `m/${id}/seat`;
const apply = (slots, changes) => { const next = { ...slots }; for (const [key, value] of Object.entries(changes)) if (key.startsWith('s/')) { if (value === null) delete next[key.slice(2)]; else next[key.slice(2)] = value; } return next; };

test('空いている一番小さい席を使い、上限を超えたら渡さない', () => {
  assert.equal(core.nextSeat(null, 3), 1);
  assert.equal(core.nextSeat({ s1: 'a', s3: 'c' }, 3), 2);
  assert.equal(core.nextSeat({ s1: 'a', s2: 'b', s3: 'c' }, 3), 0);
});
test('抜けた席を後ろから詰め、番号は必ず続きになる', () => {
  const slots = { s1: 'a', s2: 'b', s3: 'c', s4: 'd', s5: 'e', s10: 'j', s6: 'f', s7: 'g', s8: 'h', s9: 'i' };
  for (const leaving of [['b'], ['j'], ['a', 'c', 'j'], ['i', 'j'], Object.values(slots), []]) {
    const changes = core.release(slots, leaving, 's', path), next = apply(slots, changes), names = Object.keys(next);
    assert.deepEqual(names.sort(), Array.from({ length: 10 - leaving.length }, (_, at) => `s${at + 1}`).sort());
    assert.deepEqual(Object.values(next).sort(), Object.values(slots).filter(id => !leaving.includes(id)).sort());
    for (const [slot, id] of Object.entries(next)) if (slots[slot] !== id) assert.equal(changes[path(id)], Number(slot.slice(1)));
  }
});
test('契約の終わりは30日前から目印を出す', () => {
  const now = new Date(2027, 0, 1, 23, 30).getTime();
  assert.deepEqual([core.term('', now).state, core.term('2027-01-31', now), core.term('2027-02-01', now).state, core.term('2027-01-01', now), core.term('2026-12-31', now).state],
    ['none', { days: 30, state: 'near' }, 'open', { days: 0, state: 'near' }, 'over']);
});
test('場所の種類と番号の形', () => {
  assert.deepEqual([core.kindOf(core.departmentId()), core.kindOf(core.companyId()), core.kindOf(`p-${'a'.repeat(24)}`), core.kindOf('d-room')], ['department', 'company', 'project', 'company']);
  assert.match(core.inviteToken(), /^[a-z0-9]{32}$/);
});

test('企業の権限の変更と利用の停止を、部署と限定プロジェクトへ同じ更新で反映する', () => {
  const places = [{ id: 'd1', kind: 'department', from: 'c', members: { a: {}, x: {} } }, { id: 'd2', kind: 'department', from: 'c', members: { a: {} } },
    { id: 'p1', kind: 'project', from: 'c', members: { a: {}, x: {} } }, { id: 'p2', kind: 'project', from: 'd1', members: { a: {}, x: {} } }, { id: 'p3', kind: 'project', from: 'c', members: { a: {} } }];
  const rooms = changes => Object.keys(changes).filter(key => key.startsWith('roomsV2')).map(key => `${key.split('/')[1]}:${changes[key]?.role || '-'}`);
  assert.deepEqual(rooms(core.follow(places, 'x', null, 'editor')), ['d1:-', 'p1:-', 'p2:-']);
  assert.deepEqual(rooms(core.follow(places, 'x', { role: 'admin', name: 'X' }, 'editor')), ['d1:admin', 'd2:admin', 'p1:admin', 'p2:admin', 'p3:admin']);
  assert.deepEqual(rooms(core.follow(places, 'x', { role: 'viewer', name: 'X' }, 'editor')), ['p1:viewer']);
  assert.deepEqual(rooms(core.follow(places, 'a', { role: 'editor', name: 'A' }, 'admin')), ['d1:-', 'd2:-', 'p1:editor', 'p2:-', 'p3:editor']);
  assert.deepEqual(rooms(core.assign(places, 'd1', 'x', null)), ['d1:-', 'p2:-']);
  assert.deepEqual(rooms(core.assign(places, 'd1', 'n', { role: 'viewer', name: 'N' })), ['d1:viewer']);
  assert.deepEqual(rooms(core.assign(places, 'd1', 'n', { role: 'admin', name: 'N' })), ['d1:admin', 'p2:admin']);
  assert.equal(core.follow(places, 'x', null)['userBoards/x/d1'], null);
});
test('お試しは終了日の終わりまで使え、日付が変わると終わる', () => {
  const end = core.trialEndOf('2027-01-31');
  assert.equal(core.trialOver(end, new Date(2027, 0, 31, 23, 59, 0).getTime()), false);
  assert.equal(core.trialOver(end, new Date(2027, 1, 1, 0, 0, 1).getTime()), true);
  assert.deepEqual([undefined, null, NaN].map(value => core.trialOver(value)), [false, false, false]);
});
test('30日使われていない企業を見分ける。未使用なら作った日から数える', () => {
  const now = Date.UTC(2027, 1, 1), ago = days => now - days * 86400000;
  assert.deepEqual([{ lastUsed: ago(29), createdAt: ago(90) }, { lastUsed: ago(30) }, { createdAt: ago(31) }, { createdAt: ago(3) }, {}].map(item => core.quiet(item, now)), [false, true, true, false, false]);
});
