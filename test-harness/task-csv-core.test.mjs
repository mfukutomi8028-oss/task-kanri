import test from 'node:test';
import assert from 'node:assert/strict';
import '../task-csv-core.js';

const csv = globalThis.WorkBoardTaskCsv;
const board = { statuses: ['未着手', '対応中', '確認待ち', '保留', '完了'], categories: ['機器', 'その他'], assignees: ['山田', '佐藤'], currentUser: '山田' };
const now = new Date(2026, 11, 27, 12).getTime();
const planOf = (text, options = {}) => { const rows = csv.parse(text); return csv.plan({ rows, mapping: csv.guessMapping(rows[0]), board, now, ...options }); };

test('parses quotes, commas, newlines, tabs, semicolons and blank lines', () => {
  assert.deepEqual(csv.parse('\ufeffa,b\r\n"x,""y""\n2",z\r\n\r\n,\r\n'), [['a', 'b'], ['x,"y"\n2', 'z']]);
  assert.deepEqual(csv.parse('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(csv.parse('a;b\r1;2'), [['a', 'b'], ['1', '2']]);
  assert.throws(() => csv.parse('a\n"open'), /unclosed-quote/);
});

test('reads UTF-8, UTF-16 and Shift_JIS files', () => {
  assert.equal(csv.decode(new TextEncoder().encode('件名')), '件名');
  assert.equal(csv.decode(Uint8Array.from([0x8c, 0x8f, 0x96, 0xbc])), '件名');
  assert.match(csv.decode(Uint8Array.from([0xff, 0xfe, 0xf6, 0x4e, 0x0d, 0x54])), /件名$/);
});

test('merges the checklist rows of a Jooto-style file into one task', () => {
  const result = planOf(`[リスト名],[タスク名],[説明欄],[ステータス],[ラベル],[タスク担当者],[タスク締切日],[タスク締切時間],[チェックリスト名],[アイテム名],[アイテム完了フラグ]
運用,端末交換,"手順
確認",進行中,"急ぎ,機器",佐藤,2026/12/28,9:30,準備,在庫確認,1
運用,端末交換,"手順
確認",進行中,"急ぎ,機器",佐藤,2026/12/28,9:30,準備,設置,0
運用,点検,,完了,,佐藤,,,,,`);
  assert.equal(result.tasks.length, 2);
  const [first, second] = result.tasks;
  assert.deepEqual(first.checklist, [{ text: '在庫確認', done: true }, { text: '設置', done: false }]);
  assert.deepEqual([first.status, first.assignee, first.dueDate, first.dueTime, first.description], ['対応中', '佐藤', '2026-12-28', '09:30', '手順\n確認']);
  assert.deepEqual(first.tags, ['運用', '急ぎ', '機器']);
  assert.deepEqual([second.completed, second.completedAt], [true, 0]);
});

test('keeps unmatched values in the description unless the user chose a target', () => {
  const text = '件名,担当者,状態\nA,鈴木,審査中';
  const first = planOf(text);
  assert.equal(first.tasks[0].assignee, '山田');
  assert.equal(first.tasks[0].status, '未着手');
  assert.match(first.tasks[0].description, /元の担当者：鈴木/);
  assert.equal(first.values.assignee[0].matched, false);
  const chosen = planOf(text, { choices: { assignee: { 鈴木: '佐藤' }, status: { 審査中: '確認待ち' } } });
  assert.deepEqual([chosen.tasks[0].assignee, chosen.tasks[0].status, chosen.tasks[0].description], ['佐藤', '確認待ち', '']);
});

test('reads dates only when their order is certain', () => {
  assert.deepEqual(csv.parseMoment('2026年2月3日（火） 7:05'), { date: '2026-02-03', time: '07:05' });
  assert.equal(csv.parseMoment('2026-02-30'), null);
  assert.equal(csv.parseMoment('02/03/2026'), null);
  const ambiguous = planOf('件名,期限\nA,02/03/2026');
  assert.equal(ambiguous.unreadableDates, 1);
  assert.match(ambiguous.tasks[0].description, /元の期限日：02\/03\/2026/);
  assert.equal(planOf('件名,期限\nA,02/03/2026\nB,02/20/2026').tasks[0].dueDate, '2026-02-03');
});

test('skips empty titles, duplicates, excluded completed rows and oversized text', () => {
  const text = `件名,期限,状態,説明\n,,,\n,2026-01-01,,\nA,2026-01-01,,\nA,2026-01-01,,\nB,,完了,\nC,,,${'あ'.repeat(6001)}`;
  const result = planOf(text, { includeCompleted: false, existing: [{ title: 'Ａ', dueDate: '2026-01-01' }] });
  assert.equal(result.tasks.length, 0);
  assert.equal(result.skipped.length, 5);
  assert.equal(planOf(text, { skipDuplicates: false }).tasks.length, 3);
  assert.equal(csv.plan({ rows: [['x'], ['y']], mapping: { title: -1 }, board }).error, 'title-required');
});

test('shortens long titles, keeps the full text and recognises them on a second import', () => {
  const title = 'あ'.repeat(100), first = planOf(`件名\n${title}`);
  assert.equal(first.tasks[0].title.length, 80);
  assert.ok(first.tasks[0].description.startsWith(title));
  assert.equal(planOf(`件名\n${title}`, { existing: first.tasks }).tasks.length, 0);
});

test('exports neutralised formulas and restores its own file unchanged', () => {
  const source = { title: '=HYPERLINK("x")', description: '-1行目\n"引用", 2', status: '確認待ち', priority: '高', category: '機器', assignee: '佐藤',
    requester: '総務', dueDate: '2026-12-31', dueTime: '17:00', tags: ['月次', '点検'], checklist: [{ text: '手順', done: true }, { text: '報告', done: false }],
    createdAt: new Date(2026, 11, 1, 8, 30).getTime(), completedAt: 0 };
  const text = csv.exportTasks([source]);
  assert.ok(text.startsWith('\ufeff') && text.includes(`"'=HYPERLINK(""x"")"`));
  const [restored] = planOf(text).tasks;
  for (const key of Object.keys(source)) assert.deepEqual(restored[key], source[key], key);
});
