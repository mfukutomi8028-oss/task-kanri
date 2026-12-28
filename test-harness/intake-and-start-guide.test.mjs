import test from 'node:test';
import assert from 'node:assert/strict';
import '../project-core.js';
import '../origin-start-guide.js';
import { createIntakeStore, followTask, normalizeIntake } from '../workspace-intake.js';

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
  assert.deepEqual(sent[0][`intakeForms/${token}`], { board: 'b', enabled: true, title: '受付', description: '', createdAt: 'now' });
});
