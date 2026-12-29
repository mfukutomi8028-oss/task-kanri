import test from 'node:test';
import assert from 'node:assert/strict';
import '../company-work-core.js';

const core = globalThis.WorkBoardCompanyWorkCore, DAY = 86400000;

test('自分の担当は、終わったものを除いて期限の順に並べる', () => {
  const rows = core.myTasks({ a: { title: '期限なし' }, b: { title: '後', dueDate: '2027-02-01' }, c: { title: '先', dueDate: '2027-01-01' }, d: { title: '済', completedAt: 1 }, e: { title: '済2', status: '完了' } });
  assert.deepEqual(rows.map(row => row.title), ['先', '後', '期限なし']);
  assert.deepEqual(core.myTasks(null), []);
});
test('引き継ぐのは、終わっていないタスクとこれからの予定だけ', () => {
  const now = new Date(2027, 0, 5, 12).getTime();
  const found = core.openWork({ a: { assignee: '前', title: 'a' }, b: { assignee: '他' }, c: { assignee: '前', completedAt: 5 } }, { m: { assignee: '前', startAt: '2027-01-05T10:00', endAt: '2027-01-05T11:00' }, n: { assignee: '前', title: 'n', startAt: '2027-01-05T10:00', endAt: '2027-01-05T13:00' } }, '前', now);
  assert.deepEqual([found.tasks.map(item => item.id), found.schedules.map(item => item.id)], [['a'], ['n']]);
});
test('1件を渡すと担当と版だけが進み、先に担当が変わっていれば渡さない', () => {
  const ways = { from: '前', to: '後', by: '長', id: 'h1', now: 9 }, item = { title: 't', assignee: '前', revision: 3, fields: { x: 1 }, history: { 0: { id: 'h0' } } };
  const next = core.handed(item, ways);
  assert.deepEqual([next.assignee, next.revision, next.updatedBy, next.title, next.fields, next.history.map(row => row.id)], ['後', 4, '長', 't', { x: 1 }, ['h0', 'h1']]);
  assert.equal(core.handed({ ...item, assignee: '別' }, ways), null);
  assert.equal(core.handed(null, ways), null);
  assert.equal('history' in core.handed({ assignee: '前', startAt: '2027-01-01T00:00' }, ways), false);
});
test('名簿は、見出しの違いと空欄を受け付け、使えない行の理由を返す', () => {
  const options = { roles: { 編集者: 'editor', 閲覧者: 'viewer' }, taken: ['既存'], departments: [{ id: 'd-1', name: '営業' }, { id: 'd-2', name: '経理' }], free: 3 };
  const { items, ready } = core.roster([['所属', '氏名'], ['営業;経理', '一'], ['', '二'], ['', '既存'], ['', '二'], ['倉庫', '三'], ['営業', ''], ['', '四'], ['', '五'], ['', '']], options);
  assert.deepEqual(ready.map(item => [item.name, item.role, item.departments.map(place => place.id)]), [['一', 'editor', ['d-1', 'd-2']], ['二', 'editor', []], ['四', 'editor', []]]);
  assert.deepEqual(items.map(item => item.line), [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.match(items.at(-1).problem, /上限を超えます/);
  assert.equal(core.roster([['メール'], ['x']], options).error, 'no-name');
  assert.match(core.roster([['名前', '権限'], ['一', '管理者']], options).items[0].problem, /参加した後/);
  assert.match(core.roster([['名前'], ['あ'.repeat(13)]], options).items[0].problem, /12文字/);
});
test('まとめて招待できるのは1回100人まで', () => {
  const { items, ready } = core.roster([['名前'], ...Array.from({ length: 101 }, (_, at) => [`人${at}`])], { roles: { 編集者: 'editor' }, free: Infinity });
  assert.equal(ready.length, 100);
  assert.match(items.at(-1).problem, /100人まで/);
});
test('見直しの時期は3か月後。月末は、その月の最後の日にそろえる', () => {
  const from = new Date(2027, 10, 30, 9).getTime(), next = new Date(core.review({ at: from }, 0, from).next);
  assert.deepEqual([next.getFullYear(), next.getMonth(), next.getDate()], [2028, 1, 29]);
  assert.equal(core.review({ at: from }, 0, from + 80 * DAY).due, false);
  assert.equal(core.review(null, from, from + 95 * DAY).due, true);
  assert.deepEqual(core.review(null, 0), { due: false, next: 0 });
});
test('部署の状況は件数だけを返し、完了を週ごとに分ける', () => {
  const now = new Date(2027, 0, 7, 12).getTime();
  const row = core.overview({ a: { title: '秘密', dueDate: '2027-01-01' }, b: { dueDate: '2027-02-01' }, c: {} }, { x: { completedAt: now }, y: { completedAt: new Date(2027, 0, 3, 23, 59).getTime() }, z: { completedAt: new Date(2027, 0, 4).getTime() }, w: { completedAt: core.overviewFrom(now) } }, '2027-01-07', now);
  assert.deepEqual(row, { open: 3, late: 1, undated: 1, weeks: [1, 0, 0, 0, 0, 0, 1, 2] });
  assert.equal(JSON.stringify(row).includes('秘密'), false);
  assert.deepEqual(core.sum([row, row]).weeks, [2, 0, 0, 0, 0, 0, 2, 4]);
});
