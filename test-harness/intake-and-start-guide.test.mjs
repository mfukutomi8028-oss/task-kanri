import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-core.js';
import '../project-templates.js';
import '../origin-start-guide.js';
import '../qr-code.js';
import { createIntakeStore, followTask, normalizeIntake, parseKinds } from '../workspace-intake.js';

const core = globalThis.WorkBoardProjectCore, guide = globalThis.WorkBoardOriginStartGuide;
const isWeekend = date => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

test('every template makes valid tasks on working days, within the storage limits', () => {
  assert.equal(new Set(guide.TEMPLATES.map(item => item.id)).size, guide.TEMPLATES.length);
  for (const template of guide.TEMPLATES) {
    // 日曜日から始めても、土日には置かない。
    const { values, tasks, categories } = guide.build(template, template.name, '2026-12-27');
    assert.ok(core.COLORS.includes(values.color) && tasks.length >= 7 && tasks.length <= 40, template.id);
    for (const task of tasks) {
      assert.ok(task.title && task.title.length <= 80 && task.category && task.category.length <= 20 && task.estimate > 0, `${template.id}: ${task.title}`);
      assert.ok(core.isDate(task.startDate) && core.isDate(task.dueDate) && task.startDate <= task.dueDate, task.title);
      assert.ok(!isWeekend(task.startDate) && !isWeekend(task.dueDate), task.title);
      const milestone = values.milestones[task.milestoneId];
      assert.ok(milestone.startDate <= task.startDate && task.dueDate <= milestone.dueDate, task.title);
      assert.ok(categories.includes(task.category));
    }
  }
});

test('an intake follows its task and ignores tasks it cannot see', () => {
  const item = { status: 'task', taskId: 't1' };
  assert.equal(followTask(item, [{ id: 't1', completed: true }]), 'done');
  assert.equal(followTask(item, [{ id: 't1', completed: false }]), '');
  assert.equal(followTask({ ...item, status: 'done' }, [{ id: 't1', completed: false }]), 'task');
  assert.equal(followTask(item, []), '');
  // タスクを作らずに「対応済み」「見送り」としたものは、動かさない。
  assert.equal(followTask({ status: 'done', taskId: '' }, [{ id: '', completed: false }]), '');
  assert.equal(followTask({ ...item, status: 'declined' }, [{ id: 't1', completed: true }]), '');
  assert.deepEqual(normalizeIntake('x', { status: '?', title: '' }).status, 'new');
});

test('intake writes respect the role and the connection', async () => {
  const sent = [];
  const make = (role, online = true) => createIntakeStore({
    api: { db: {}, ref: () => ({}), onValue() {}, update: async (_, changes) => { sent.push(changes); }, serverTimestamp: () => 'now' },
    account: true, roomId: 'b', sharedPath: 'roomsV2/b/shared', role, tasks: () => [], currentUser: () => '合成', isOnline: () => online, onChange() {}
  });
  assert.equal((await make('viewer').dispatch({ type: 'intake.delete', id: 'x' })).error, 'permission-denied');
  assert.equal((await make('editor').dispatch({ type: 'intake.form.save', title: '受付' })).error, 'permission-denied');
  assert.equal((await make('admin').dispatch({ type: 'intake.form.save', title: ' ' })).error, 'invalid-input');
  assert.equal((await make('admin', false).dispatch({ type: 'intake.form.save', title: '受付' })).error, 'write-not-available');
  assert.equal(sent.length, 0);
  assert.equal((await make('admin').dispatch({ type: 'intake.form.save', title: '受付' })).ok, true);
  const token = sent[0]['roomsV2/b/shared/intakeForm'].token;
  assert.match(token, /^[A-Za-z0-9]{32}$/);
  assert.deepEqual(sent[0][`intakeForms/${token}`], { board: 'b', enabled: true, title: '受付', description: '', askDept: false, askDue: false, kinds: '', project: null, asks: null, createdAt: 'now' });
  const asks = [{ id: 'f1', name: '機器番号', type: 'text', options: [], required: true }];
  assert.equal((await make('admin').dispatch({ type: 'intake.form.save', title: '受付', asks })).error, 'invalid-asks', 'プロジェクトの無い項目は尋ねられない');
  assert.equal((await make('admin').dispatch({ type: 'intake.form.save', title: '受付', project: 'p1', asks })).ok, true);
  const form = Object.values(sent.at(-1)).find(value => value?.board);
  assert.deepEqual([form.project, JSON.parse(form.asks)], ['p1', asks]);
  assert.equal((await make('admin').dispatch({ type: 'intake.form.save', title: '受付', kinds: 'あ'.repeat(41) })).error, 'invalid-kinds');
  assert.equal((await make('admin').dispatch({ type: 'intake.form.save', title: '受付', kinds: Array.from({ length: 13 }, (_, i) => `種類${i}`).join('\n') })).error, 'invalid-kinds');
});

test('a reply stays with the public status until it is withdrawn or the intake is deleted', async () => {
  const sent = [], listeners = [];
  const store = createIntakeStore({
    api: { db: {}, ref: (_, path) => path, query: path => path, orderByChild() {}, limitToLast() {}, onValue: (path, next) => { listeners.push([path, next]); }, update: async (_, changes) => { sent.push(changes); }, serverTimestamp: () => 'now' },
    account: true, roomId: 'b', sharedPath: 'roomsV2/b/shared', role: 'editor', tasks: () => [], currentUser: () => '合成', isOnline: () => true, onChange() {}
  });
  store.start();
  const receive = value => listeners.find(([path]) => path === 'roomsV2/b/intake')[1]({ val: () => ({ x: { title: '合成', status: 'new', createdAt: 1, ...value } }) });
  receive({});
  assert.equal((await store.dispatch({ type: 'intake.reply', id: 'x', reply: 'あ'.repeat(501) })).error, 'invalid-reply');
  await store.dispatch({ type: 'intake.reply', id: 'x', reply: ' 明日うかがいます ' });
  assert.equal(sent.at(-1)['roomsV2/b/intake/x/reply'], '明日うかがいます');
  assert.deepEqual(sent.at(-1)['intakeStatus/b/x'], { status: 'new', updatedAt: 'now', reply: '明日うかがいます' });
  receive({ reply: '明日うかがいます' });
  await store.dispatch({ type: 'intake.status', id: 'x', status: 'done' });
  assert.equal(sent.at(-1)['intakeStatus/b/x'].reply, '明日うかがいます');
  await store.dispatch({ type: 'intake.reply', id: 'x', reply: '' });
  assert.equal(sent.at(-1)['roomsV2/b/intake/x/reply'], null);
  assert.deepEqual(sent.at(-1)['intakeStatus/b/x'], { status: 'new', updatedAt: 'now' });
  await store.dispatch({ type: 'intake.delete', id: 'x' });
  assert.deepEqual(sent.at(-1), { 'roomsV2/b/intake/x': null, 'intakeStatus/b/x': { status: 'new', updatedAt: 'now' } });
});

test('form questions drop blank and repeated kinds, and unusable dates', () => {
  assert.deepEqual(parseKinds(' 端末 \r\n\n端末\nその他'), ['端末', 'その他']);
  assert.equal(normalizeIntake('x', { due: '2027-01-15' }).due, '2027-01-15');
  assert.equal(normalizeIntake('x', { due: '来週' }).due, '');
});

test('the QR code has the size and fixed patterns that readers look for', () => {
  const { matrix, svg } = globalThis.WorkBoardQrCode, text = `https://example.test/request.html?f=${'A'.repeat(32)}`, grid = matrix(text);
  assert.equal(grid.length, 37); // 68文字は型番5
  for (const [x, y] of [[0, 0], [30, 0], [0, 30]]) assert.deepEqual(grid[y].slice(x, x + 7), Array(7).fill(true));
  assert.ok(grid[29][8], 'the fixed dark module');
  assert.match(svg(text), /viewBox="0 0 45 45"/);
  assert.throws(() => matrix('a'.repeat(214)), RangeError);
});
