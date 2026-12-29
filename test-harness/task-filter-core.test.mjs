import test from 'node:test';
import assert from 'node:assert/strict';
import '../search-text-core.js';
import '../task-filter-core.js';

const core = globalThis.WorkBoardTaskFilterCore;
const today = '2026-12-28', me = '山田';
const base = { status: '未着手', assignee: '佐藤', category: '機器', priority: '中', due: '', startDate: '', completed: false, title: '', tags: [] };
const tasks = [
  { ...base, number: 1, title: 'プリンタの交換', assignee: '自分', due: '2026-12-27' },
  { ...base, number: 12, title: '棚卸し', status: '確認待ち', createdByMe: true, due: '2026-12-31', priority: '高' },
  { ...base, number: 3, title: '来年の準備', assignee: '自分', startDate: '2027-01-05', projectId: 'p1' },
  { ...base, number: 4, title: '済んだ点検', status: '完了', completed: true, completedAt: new Date(2026, 11, 28, 9).getTime(), due: '2026-12-20', watching: true },
  { ...base, number: 5, title: '見守る仕事', assignee: '', watching: true }
];
const found = (filter, options) => tasks.filter(core.tester(filter, { today, me, ...options })).map(task => task.number);

test('区分ごとに、当てはまるタスクだけを返す', () => {
  assert.deepEqual(found({}), [1, 12, 5]);
  assert.deepEqual(found({ scope: 'all' }), [1, 12, 3, 4, 5]);
  assert.deepEqual(found({ scope: 'late' }), [1]);
  assert.deepEqual(found({ scope: 'reserved' }), [3]);
  assert.deepEqual(found({ scope: 'watching' }), [5]);
  assert.deepEqual(found({ scope: 'delegated' }), [12]);
  assert.deepEqual(found({ scope: 'review' }), [12]);
  assert.deepEqual(found({ scope: 'constructor' }), found({}));
});

test('同じ項目はどれか、違う項目はすべてに当てはまるものを返す', () => {
  assert.deepEqual(found({ status: ['未着手', '確認待ち'] }), [1, 12, 3, 5]);
  assert.deepEqual(found({ status: ['未着手', '確認待ち'], priority: ['高'] }), [12]);
  assert.deepEqual(found({ assignee: ['@none'] }), [5]);
  assert.deepEqual(found({ assignee: ['@me'] }), found({ assignee: [me] }));
  assert.deepEqual(found({ project: ['p1'] }), [3]);
});

test('開始前のタスクは、くわしい条件かガントチャートのときだけ出す', () => {
  assert.ok(!found({}).includes(3));
  assert.ok(found({}, { unstarted: true }).includes(3));
  assert.ok(found({ status: ['未着手'] }).includes(3));
});

test('番号と言葉で探せる', () => {
  assert.deepEqual(found({ words: '#12' }), [12]);
  assert.deepEqual(found({ words: '＃1' }), [1]);
  assert.deepEqual(found({ words: '点検', scope: 'all' }), [4]);
});

test('日付は月曜始まりの週や期間で比べ、完了したものは期限切れに入れない', () => {
  assert.deepEqual(core.rangeOf({ preset: 'week' }, today), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(core.rangeOf({ preset: 'week' }, '2027-01-03'), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(core.rangeOf({ preset: 'month' }, '2028-02-10'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(found({ due: { preset: 'late' }, scope: 'all' }), [1]);
  assert.deepEqual(found({ due: { preset: 'none' } }), [3, 5]);
  assert.deepEqual(found({ completed: { preset: 'today' }, scope: 'all' }), [4]);
  assert.deepEqual(found({ due: { from: '2026-12-31', to: '2026-12-27' } }), [1, 12]);
});

test('URLの文字列は同じ条件なら必ず同じになり、元に戻せる', () => {
  const filter = { words: '点検 & 交換', scope: 'mine', status: ['対応中', '未着手'], due: { from: '2026-12-01', to: '' }, created: { preset: 'last7' } };
  const text = core.encode(filter);
  assert.equal(text, core.encode({ ...filter, status: ['未着手', '対応中'] }));
  assert.ok(core.same(core.decode(text), filter));
  assert.equal(core.encode({}), '');
  assert.equal(core.encode(core.decode('s=bogus&du=2026-02-31~&cr=zzz')), '');
});

test('壊れた値や多すぎる値は、知っている形に直す', () => {
  assert.deepEqual(core.normalize(null), { scope: 'active' });
  assert.equal(core.normalize({ status: Array.from({ length: 90 }, (_, i) => `状態${i}`) }).status.length, 40);
  assert.deepEqual(core.normalize({ status: ['', 3, '対応中', '対応中'] }).status, ['対応中']);
});

test('無くなった分類は条件から外し、何を外したかを返す', () => {
  const { filter, missing } = core.prune({ category: ['機器', '昔の分類'], assignee: ['@me'] }, { category: new Set(['機器']), assignee: new Set() });
  assert.deepEqual(filter, { scope: 'active', category: ['機器'], assignee: ['@me'] });
  assert.deepEqual(missing, [{ key: 'category', label: '分類', value: '昔の分類' }]);
});

test('札の文章に、複数の値と期間を出す', () => {
  assert.deepEqual(core.describe({ assignee: ['@me', '@none'], due: { from: '2026-12-28', to: '2027-01-03' } }).map(item => `${item.label} ${item.text}`),
    ['担当 自分、担当未設定', '期限 2026/12/28〜2027/01/03']);
});
