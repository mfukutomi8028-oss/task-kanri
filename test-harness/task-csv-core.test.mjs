import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-core.js';
import '../import-links-core.js';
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
  const text = csv.exportTasks([{ ...source, id: 't1' }], [], { t1: { date: '2026-12-20' } });
  assert.ok(text.startsWith('\ufeff') && text.includes(`"'=HYPERLINK(""x"")"`));
  const [restored] = planOf(text).tasks;
  for (const key of Object.keys(source)) assert.deepEqual(restored[key], source[key], key);
  assert.equal(restored.startDate, '2026-12-20');
});

test('年のない日付は、いまに近い年として読む', () => {
  const at = new Date(2026, 11, 30).getTime(), read = text => csv.parseMoment(text, '', at)?.date;
  assert.deepEqual(['1月20日', '1/20', '12/25', '11/5', '13/40', '2027/1/20'].map(read), ['2027-01-20', '2027-01-20', '2026-12-25', '2026-11-05', undefined, '2027-01-20']);
  assert.equal(csv.parseMoment('1/20'), null);
});

// ---- 引っ越し ----
const links = globalThis.WorkBoardImportLinks, projects = globalThis.WorkBoardProjectCore;
const BACKLOG = `ID,プロジェクト名,キー,種別,カテゴリー名,マイルストーン,件名,詳細,状態,優先度,登録者,登録日,担当者,期限日,更新者,更新日,開始日,予定時間,実績時間,親課題キー,お客さま,契約番号
1,移行,MOVE-1,タスク,機器,1期,全体,"1行目
2行目, ""引用""",処理中,中,佐藤,2026/11/01,佐藤,2026/12/31,佐藤,2026/12/01,2026/11/05,10,2.5,,A社,007
2,移行,MOVE-2,タスク,機器,1期,設計,,未対応,高,佐藤,2026/11/01,山田,,佐藤,2026/12/01,,,,MOVE-1,A社,008
3,移行,MOVE-3,タスク,機器,"2期
3期",画面,,処理済み,中,佐藤,2026/11/01,山田,,佐藤,2026/12/01,,,,MOVE-2,B社,009
4,移行,MOVE-4,タスク,機器,,細部,,レビュー待ち中,中,佐藤,2026/11/01,山田,2026/12/01,佐藤,2026/12/01,2026/12/20,,,MOVE-3,B社,010
5,移行,MOVE-5,タスク,機器,,迷子,,完了,中,佐藤,2026/11/01,山田,,佐藤,2026/12/01,,,,OTHER-9,A社,011`;
test('親子・マイルストーン・開始日・時間をつなぎ、つなげないものは説明へ残す', () => {
  const rows = csv.parse(BACKLOG), mapping = csv.guessMapping(rows[0]), project = projects.normalizeProject({ id: 'p', name: '移行', milestones: { m1: { name: '1期' } } });
  assert.deepEqual([rows[0][mapping.key], rows[0][mapping.parent]], ['キー', '親課題キー']);
  const result = csv.plan({ rows, mapping, project, board, now }), by = Object.fromEntries(result.tasks.map(task => [task.title, task]));
  assert.deepEqual([by.設計.parentLine, by.画面.parentLine, by.細部.parentLine, by.迷子.parentLine], [2, 3, 3, undefined]);
  assert.deepEqual([by.全体.depth, by.設計.depth, by.画面.depth, by.細部.depth], [0, 1, 2, 2]);
  assert.deepEqual([result.linked, result.lostParents, result.milestones, result.newMilestones], [3, 2, ['1期', '2期'], ['2期']]);
  assert.deepEqual([by.全体.startDate, by.全体.estimate, by.全体.actual, by.全体.milestoneName, by.全体.importKey, by.全体.description], ['2026-11-05', 10, 2.5, '1期', 'MOVE-1', '1行目\n2行目, "引用"']);
  assert.match(by.迷子.description, /元の親：OTHER-9/); assert.match(by.画面.description, /元のマイルストーン：3期/); assert.match(by.細部.description, /元の開始日：2026\/12\/20/);
  // プロジェクトなしではマイルストーンを作れないので、説明へ残す。親子はつなぐ。
  const loose = csv.plan({ rows, mapping, board, now });
  assert.deepEqual([loose.linked, loose.milestones], [3, []]); assert.match(loose.tasks[0].description, /元のマイルストーン：1期/);
});
test('前に取り込んだタスクは飛ばし、続きのファイルの親にする。輪は切る', () => {
  const project = projects.normalizeProject({ id: 'p', name: '移行' }), existing = [{ id: 'old', title: '全体', dueDate: '2026-12-31', projectId: 'p', importKey: 'MOVE-1' }];
  const run = (text, list = existing) => { const rows = csv.parse(text); return csv.plan({ rows, mapping: csv.guessMapping(rows[0]), project, board, existing: list, now }); };
  const next = run('キー,件名,親課題キー\nMOVE-1,名前を変えた全体,\nMOVE-7,続き,move-1');
  assert.deepEqual([next.skipped[0].reason, next.tasks[0].parentId, next.tasks[0].depth], ['前に取り込んだタスクです', 'old', 1]);
  assert.equal(run('キー,件名,親課題キー\nMOVE-7,続き,MOVE-1', [{ ...existing[0], projectId: 'other' }]).tasks[0].parentId, undefined);
  const loop = run('キー,件名,親課題キー\nA,一,B\nB,二,A\nC,三,C');
  assert.deepEqual(loop.tasks.map(task => task.parentLine), [undefined, undefined, undefined]);
  // 番号の列が無くても、件名が1件だけならつなぐ。
  assert.deepEqual(run('Name,Parent Task\n親の仕事,\n子の仕事,親の仕事', []).tasks.map(task => task.parentLine), [undefined, 2]);
  assert.equal(run('Name,Parent Task,Due Date\n同名,,2026-01-01\n同名,,2026-01-02\n子,同名,', []).tasks[2].parentLine, undefined);
});
test('当てはまる先の無い列を項目に、当てはまらない状態をプロジェクトの状態にする', () => {
  const rows = csv.parse(BACKLOG), mapping = csv.guessMapping(rows[0]), columns = links.spareColumns(rows, mapping, value => csv.parseMoment(value));
  assert.deepEqual(columns.map(item => [item.name, item.type]), [['種別', 'select'], ['お客さま', 'select'], ['契約番号', 'text']]);
  assert.deepEqual(columns[1].options, ['A社', 'B社']);
  const match = value => csv.matchStatus(value, board);
  assert.deepEqual(links.statusesFor(['処理中', '未対応', '完了'], match), []);
  assert.deepEqual(links.statusesFor(['処理中', '未対応', 'レビュー待ち中', '完了'], match).map(item => item.name), ['処理中', 'レビュー待ち中']);
  assert.deepEqual(links.spareColumns([['件名', '金額', '納品'], ['a', '1,200', '2026/1/2'], ['b', '-3.5', '2026/1/3']], { title: 0 }, value => csv.parseMoment(value)).map(item => item.type), ['number', 'date']);
});
test('対応付けは見出しが同じファイルにだけ使い、まとまりは子から先に並べる', () => {
  let kept = links.keepMap(null, ['件名', '状態'], { mapping: { title: 0 } }, 1);
  kept = links.keepMap(kept, ['A'], { mapping: { title: 0 } }, 2); kept = links.keepMap(kept, ['件名', '状態'], { mapping: { title: 1 } }, 3);
  assert.equal(kept.length, 2); assert.equal(links.findMap(kept, ['件名 ', '状態']).mapping.title, 1);
  assert.equal(links.findMap(kept, ['状態', '件名']), null); assert.equal(links.findMap('壊れた値', ['A']), null);
  const id = links.batchId(now, 'abcd12'), task = (name, parentId = '') => ({ id: name, parentId, projectId: 'p', importBatch: id, createdBy: '山田' });
  const [batch] = links.batches([task('a'), task('b', 'a'), task('c', 'b'), { id: 'x' }, { id: 'y', importBatch: '<b>' }]);
  assert.deepEqual([batch.at, batch.count, batch.ids, batch.projectIds], [now, 3, ['c', 'b', 'a'], ['p']]);
});
test('1,000件の親子を1秒以内に計画する', () => {
  const text = `キー,件名,説明,親課題キー\n${Array.from({ length: 1000 }, (_, at) => `K-${at},"業務 ${at}","説明\n${at}",${at % 10 ? `K-${at - at % 10}` : ''}`).join('\n')}`;
  const from = performance.now(), result = planOf(text);
  assert.deepEqual([result.tasks.length, result.linked], [1000, 900]); assert.ok(performance.now() - from < 1000);
});
