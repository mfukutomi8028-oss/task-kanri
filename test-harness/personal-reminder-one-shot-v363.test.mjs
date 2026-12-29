import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const source = await read('reminders-v152.js');

// お知らせの表示と通知は reminder-center.js の責務。ここでは渡された項目と、一度だけ鳴らす契約を確かめる。
function centerDouble(user, onAlert) {
  const alerted = new Set();
  let items = [];
  return {
    sync(source, next) { assert.equal(source, 'task'); items = next; },
    alertOnce(item) { const key = user() + ':' + item.key; if (!alerted.has(key)) { alerted.add(key); onAlert(item); } },
    get items() { return items; }
  };
}

function boot({ time = '2026-10-08T10:00:00', offset = 300000 } = {}) {
  let now = new Date(time).getTime(), hidden = false, user = '福冨', timerId = 3000;
  const timers = new Map(), fired = [], events = new Map(), documentEvents = new Map();
  const reminders = { t1: { at: now + offset, note: '確認' } };
  const task = { title: '確認対象', status: 'open' };
  const taskMap = new Map([['t1', task]]);
  const W = {
    currentUser: () => user,
    taskMap: () => taskMap,
    remindersFor: () => reminders,
    reminderFor: id => reminders[id] || null,
    isCompleted: t => t.status === 'done',
    notify: () => {},
    writeReminder: async () => ({ ok: true })
  };
  const NativeDate = Date;
  class Clock extends NativeDate {
    constructor(...args) { if (!args.length) super(now); else super(...args); }
    static now() { return now; }
  }
  const record = (map, name, cb) => map.set(name, [...(map.get(name) || []), cb]);
  const window = {
    WorkBoardWorkflowV152: W,
    WorkBoardReminderCenter: centerDouble(() => user, item => fired.push(item.title)),
    addEventListener: (name, cb) => record(events, name, cb)
  };
  const document = {
    get hidden() { return hidden; },
    getElementById: () => null,
    addEventListener: (name, cb) => record(documentEvents, name, cb)
  };
  const context = vm.createContext({
    window, document, Date: Clock,
    requestAnimationFrame: cb => { if (!hidden) cb(); },
    setInterval: () => { throw new Error('30-second polling must be retired'); },
    setTimeout: (callback, delay) => {
      const id = ++timerId; timers.set(id, { callback, delay }); return id;
    },
    clearTimeout: id => timers.delete(id),
    MutationObserver: class { observe() {} }
  });
  vm.runInContext(source, context, { filename: 'reminders-v152.js' });
  return {
    reminders, task, timers, fired,
    advance: ms => { now += ms; },
    setUser: v => { user = v; },
    emit: name => (events.get(name) || []).forEach(fn => fn()),
    focus: () => (events.get('focus') || []).forEach(fn => fn()),
    pageshow: () => (events.get('pageshow') || []).forEach(fn => fn()),
    visibility: value => { hidden = value; (documentEvents.get('visibilitychange') || []).forEach(fn => fn()); },
    tick: () => { const entry = timers.entries().next().value; if (!entry) return false; timers.delete(entry[0]); entry[1].callback(); return true; },
  };
}

test('Ver.363 owns exactly one reminder deadline timeout and notifies once', () => {
  const b = boot();
  assert.equal(b.timers.size, 1);
  assert.equal([...b.timers.values()][0].delay, 300000);
  assert.equal(b.fired.length, 0);
  b.advance(300000);
  assert.equal(b.tick(), true);
  assert.equal(b.fired.length, 1);
  assert.equal(b.timers.size, 0, '待つものがなければ仕掛けも残さない');
  b.emit('workflow-v150-update');
  b.focus();
  b.pageshow();
  assert.equal(b.timers.size, 0);
  assert.equal(b.fired.length, 1);
});

test('Ver.363 background retains timer; visible, focus, pageshow and reschedule stay idempotent', () => {
  const b = boot();
  b.visibility(true);
  assert.equal(b.timers.size, 1);
  b.visibility(false);
  b.focus(); b.pageshow(); b.emit('workflow-v152-update');
  assert.equal(b.timers.size, 1);
  b.reminders.t1 = { at: new Date('2026-10-08T10:02:00').getTime(), note: '変更' };
  b.emit('workflow-v152-update');
  assert.equal(b.timers.size, 1);
  assert.equal([...b.timers.values()][0].delay, 120000);
  b.advance(120000);
  b.tick();
  assert.equal(b.fired.length, 1);
  b.task.status = 'done';
  b.emit('workflow-v150-update');
  assert.equal(b.fired.length, 1);
});


test('Ver.363 delivers deadline and re-arms while hidden when animation frames are suspended', () => {
  const b = boot();
  b.visibility(true);
  b.advance(300000);
  assert.equal(b.tick(), true);
  assert.equal(b.fired.length, 1, 'background deadline must not depend on rAF');

  b.reminders.t1 = { at: new Date('2026-10-08T10:06:00').getTime(), note: 'background update' };
  b.emit('workflow-v152-update');
  assert.equal([...b.timers.values()][0].delay, 60000, 'background workflow update must re-arm earlier deadline');
  b.advance(60000);
  b.tick();
  assert.equal(b.fired.length, 2, 'updated reminder must fire in background');
});

test('Ver.363 catches up overdue on focus and preserves user-scoped dedup', () => {
  const b = boot();
  b.advance(300001);
  b.focus();
  assert.equal(b.fired.length, 1);
  b.pageshow();
  assert.equal(b.fired.length, 1);
  b.setUser('土屋');b.emit('workflow-v150-update');
  assert.equal(b.fired.length, 2);
  b.reminders.t1 = { at: new Date('2026-10-08T10:04:00').getTime(), note: '別日時' };
  b.emit('workflow-v152-update');
  assert.equal(b.fired.length, 3);
  b.task.status = 'done';b.emit('workflow-v150-update');
  assert.equal(b.fired.length, 3);
});
