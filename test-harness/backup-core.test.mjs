import test from 'node:test';
import assert from 'node:assert/strict';
await import('../backup-core.js');
const core = globalThis.WorkBoardBackupCore, DAY = 86400000, STAMP = { '.sv': 'timestamp' };
const board = () => ({
  shared: { meta: { roomName: '元', users: ['A', 'B'] }, tasks: { a: { title: '日本語\n改行', comments: [{ text: 'x' }] }, b: { title: 'b' } }, intakeForm: { token: 't' }, backup: { at: 1 }, weekHours: [1, 2] },
  documents: { index: { d: { title: '手順', revision: 3 } }, body: { d: { text: '本文', revision: 3 } }, history: { d: [null, { size: 1 }, { size: 2 }] }, text: { d: [null, 'い', 'ろ'] }, editing: { d: { u: { at: 1 } } } },
  worklogs: { w: { task: 'a', minutes: 30 } }, workTotals: { a: 30 }, projectTemplates: { index: { t: { name: 'n', savedAt: 5 } }, body: { t: '{}' } }, views: { v: { name: 'n', by: 'old', updatedAt: 5 } }
});
const make = async raw => JSON.stringify(await core.make(raw, { name: '元', by: 'A', now: 1000 }));
// 書き戻しを、保存先の代わりに手元のオブジェクトへ行う。
function apply(packs) {
  const out = {};
  for (const pack of packs) for (const [path, value] of Object.entries(pack)) { const keys = path.split('/'), last = keys.pop(); let at = out; for (const key of keys) at = at[key] ??= {}; at[last] = structuredClone(value); }
  return out;
}
test('保存して読み戻すと件数と中身が一致し、元のボードだけのものは入らない', async () => {
  const { boards: [file], error } = await core.read(await make(board()));
  assert.equal(error, undefined);
  assert.deepEqual([file.counts.tasks, file.counts.documents, file.counts.worklogs, file.name], [2, 1, 1, '元']);
  assert.equal(file.data.shared.intakeForm, undefined); assert.equal(file.data.shared.backup, undefined); assert.equal(file.data.documents.editing, undefined);
  const back = apply(core.chunks(file.data, { uid: 'new', stamp: STAMP }));
  assert.deepEqual(back.shared.tasks, file.data.shared.tasks);
  assert.equal(back.views.v.by, 'new');
  for (const part of ['history', 'text']) back.documents[part].d = Object.assign([null], back.documents[part].d);
  assert.deepEqual(core.compare(file.data, back), { ok: true, differ: [], counts: file.counts });
  back.shared.tasks.b.title = '違う'; delete back.worklogs.w;
  assert.deepEqual(core.compare(file.data, back).differ, ['shared/tasks', 'worklogs']);
});
test('控えでないもの、途中で切れたもの、書き換えられたものは受け付けない', async () => {
  const text = await make(board());
  assert.equal((await core.read(text.slice(0, -20))).error, 'not-json');
  assert.equal((await core.read('{"a":1}')).error, 'not-backup'); assert.equal((await core.read('null')).error, 'not-backup');
  assert.equal((await core.read(text.replace('手順', '手順書'))).error, 'broken');
  assert.equal((await core.read(text.replace('"version":1', '"version":2'))).error, 'newer');
  assert.ok((await core.read(`\uFEFF${text}`)).boards);
});
test('会社全体の控えは、場所ごとの控えに分けて読み戻せる。1か所でも壊れていれば受け付けない', async () => {
  const one = async (name, title) => core.make({ ...board(), shared: { tasks: { a: { title } } } }, { name, by: 'A', now: 1000 });
  const whole = core.makeCompany([await one('全社', '共通の仕事'), await one('営業部', '見積もり')], { name: '合成の企業', by: 'A', now: 2000 }), text = JSON.stringify(whole);
  const { company, boards, error } = await core.read(text);
  assert.equal(error, undefined);
  assert.deepEqual([company, boards.map(item => item.name), boards[1].data.shared.tasks.a.title], ['合成の企業', ['全社', '営業部'], '見積もり']);
  assert.equal((await core.read(text.replace('見積もり', '別の件'))).error, 'broken');
  assert.equal((await core.read(JSON.stringify({ ...whole, boards: [] }))).error, 'broken');
  assert.equal((await core.read(JSON.stringify({ ...whole, version: 2 }))).error, 'newer');
});
test('番号の抜けた並びも、ファイルにしてから読み戻せる', async () => {
  const raw = board(), text = []; text[2] = 'ろ'; raw.documents.text.d = text;
  assert.equal((await core.read(await make(raw))).error, undefined);
});
test('大きいボードは分けて書き、文書は一覧と本文を分けない', () => {
  const tasks = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`t${at}`, { d: 'x'.repeat(100000) }]));
  const packs = core.chunks({ ...board(), shared: { tasks } }, { uid: 'u', stamp: STAMP });
  assert.ok(packs.length >= 3 && packs.every(pack => JSON.stringify(pack).length < 1700000));
  const withDoc = packs.find(pack => pack['documents/index/d']);
  assert.ok(withDoc['documents/body/d'] && withDoc['documents/history/d/2'] && !('documents/history/d/0' in withDoc));
  assert.equal(new Set(packs.flatMap(Object.keys)).size, packs.flatMap(Object.keys).length);
});
test('30日を過ぎたときだけ知らせる', () => {
  assert.equal(core.due({ at: 0 }, 0, 31 * DAY), true); assert.equal(core.due({ at: 5 * DAY }, 0, 35 * DAY), false);
  assert.equal(core.due(null, 0, 31 * DAY), true); assert.equal(core.due(null, 10 * DAY, 31 * DAY), false);
});
