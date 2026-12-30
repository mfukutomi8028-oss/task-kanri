import test from 'node:test';
import assert from 'node:assert/strict';
await import('../person-data-core.js');
await import('../origin-retention.js');
const { collect, table, former, stopped, stopDetail } = globalThis.WorkBoardPersonDataCore, { expired } = globalThis.WorkBoardOriginRetention;
const person = { uid: 'uidB', name: '佐藤' };

test('その人が書いたもの、担当したもの、その人についての記録だけを集める', () => {
  const rows = collect({
    shared: { tasks: { t1: { title: '機器の点検', assignee: '佐藤', createdBy: '鈴木', createdAt: Date.parse('2026-12-01T09:00:00'), comments: { c1: { text: '終わりました', author: '佐藤', at: Date.parse('2026-12-02T09:00:00') }, c2: { text: '鈴木の書き込み', author: '鈴木', at: Date.parse('2026-12-03T09:00:00') } } },
      t2: { title: '別の人の仕事', assignee: '鈴木' } }, meta: { users: ['佐藤', '鈴木'] } },
    people: { uidB: { title: '主任', phone: '123' }, uidA: { title: '課長' } }, logins: { uidB: { s1: { device: 'Windows・Edge', seen: Date.parse('2026-12-04T09:00:00') } } },
    audit: { a1: { at: Date.parse('2026-12-05T09:00:00'), uid: 'uidB', name: '佐藤', action: 'export.file', target: 'タスク' } }
  }, person);
  const text = JSON.stringify(rows);
  assert.ok(!text.includes('鈴木の書き込み') && !text.includes('別の人の仕事') && !text.includes('課長'));
  assert.deepEqual(rows.filter(row => ['タスク', 'コメント'].includes(row.kind)), [{ kind: 'コメント', role: '書いた人', at: '2026-12-02 09:00', text: '終わりました' }, { kind: 'タスク', role: '担当', at: '2026-12-01 09:00', text: '機器の点検' }]);
  assert.ok(rows.some(row => row.kind === '名簿' && row.text === '主任'));
  assert.ok(rows.some(row => row.kind === '操作の記録'));
  assert.deepEqual(table([{ name: '全社', rows: rows.slice(-1) }])[0], ['場所', '種類', '関わり方', '日時', '内容']);
});
test('利用を停止した人の名前は、操作の記録から分かる', () => {
  const audit = { a: { at: 1, uid: 'uidB', name: '佐藤' }, b: { at: 2, uid: 'uidA', name: '鈴木' } };
  assert.deepEqual(former(audit, { uidB: { s1: {} }, uidC: { s1: {} } }, { uidA: { name: '鈴木' } }), [{ uid: 'uidC', name: '' }, { uid: 'uidB', name: '佐藤' }]);
  assert.deepEqual(former(null, null, null), []);
});
test('利用を停止した人だけを、新しい順に返す。戻った人と、個人の記録を消した人は出ない', () => {
  const stop = (at, target) => ({ at, uid: 'uidA', name: '鈴木', action: 'member.stop', target });
  const audit = { a: { at: 1, uid: 'uidB', name: '佐藤' }, b: stop(10, '佐藤'), c: stop(20, '高橋'), d: stop(5, '伊藤'), e: { ...stop(6, '伊藤'), action: 'member.forget' }, f: stop(3, '田中'), h: { ...stop(15, '渡辺'), detail: stopDetail('uidF', ['営業部', '総務部']) }, g: { at: 2, uid: 'uidE', name: '社外' } };
  assert.deepEqual(stopped(audit, {}, { uidA: { name: '鈴木' }, uidD: { name: '田中' } }), [{ uid: '', name: '高橋', places: '', at: 20 }, { uid: 'uidF', name: '渡辺', places: '営業部、総務部', at: 15 }, { uid: 'uidB', name: '佐藤', places: '', at: 10 }]);
  assert.deepEqual(stopped(null, null, null), []);
  assert.equal(stopDetail('u'.repeat(28), Array(30).fill('とても長い部署の名前')).length, 120);
});
test('完了してから決めた年数を過ぎたタスクだけを、古い順に出す', () => {
  const now = Date.parse('2027-01-10T00:00:00'), at = text => Date.parse(`${text}T00:00:00`);
  const tasks = [{ id: 'a', completed: true, completedAt: at('2024-01-09') }, { id: 'b', completed: true, completedAt: at('2024-01-11') }, { id: 'c', completed: true, completedAt: at('2020-05-01') }, { id: 'd', completed: false, completedAt: at('2020-05-01') }, { id: 'e', completed: true, completedAt: 0 }];
  assert.deepEqual(expired(tasks, 3, now).map(task => task.id), ['c', 'a']);
  assert.deepEqual([expired(tasks, 0, now), expired(tasks, 2, now)], [[], []]);
});
