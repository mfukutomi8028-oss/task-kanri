import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

import '../notice-core.js';

const source = await readFile(new URL('../notice-settings.js', import.meta.url), 'utf8');
const { normalize, isQuiet } = globalThis.WorkBoardNoticeCore;
function load(saved) {
  const storage = new Map(saved ? [['work-board-notice-settings:r:田中', JSON.stringify(saved)], ['systemTaskUser', '田中']] : [['systemTaskUser', '田中']]);
  const target = new EventTarget();
  Object.assign(target, { WorkBoardNoticeCore: globalThis.WorkBoardNoticeCore, location: { search: '?room=r' }, localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    WorkBoardSession: { ready: Promise.resolve({ account: false }) } });
  vm.runInNewContext(source, { window: target, CustomEvent, URLSearchParams, console, Date, Object, Set });
  return target.WorkBoardNoticeSettings;
}
const at = value => new Date(value).getTime();
const plain = value => JSON.parse(JSON.stringify(value));

test('設定が無ければ、すべて受け取り、PCの通知は今までどおり予定・受付・タスクの期限だけ', () => {
  const settings = load();
  for (const type of ['mention', 'reply', 'assign', 'comment', 'reaction', 'status', 'watch', 'update']) assert.equal(settings.receives(type), true);
  assert.deepEqual(plain(settings.KINDS.filter(kind => settings.policy(kind.id).desktop).map(kind => kind.id)), ['intake', 'schedule', 'due']);
  assert.deepEqual(plain(settings.policy('schedule')), { show: true, desktop: true, sound: true });
});

test('メンションは、保存した内容を書き換えても受け取りを止められない', () => {
  assert.equal(normalize({ kinds: { mention: { on: false } } }).kinds.mention.on, true);
  assert.equal(normalize({ kinds: { status: { on: false } } }).kinds.status.on, false);
  assert.deepEqual(plain(normalize({ quiet: { on: true, from: '99:00', to: 5 } }).quiet), { on: true, from: '22:00', to: '07:00', holidays: false });
});

test('夜をまたぐ時間帯と、土日・祝日を判定する', () => {
  const night = { on: true, from: '22:00', to: '07:00', holidays: false };
  // 2026-12-28 は月曜日
  assert.deepEqual(['21:59', '22:00', '23:30', '06:59', '07:00'].map(time => isQuiet(night, at(`2026-12-28T${time}:00`))), [false, true, true, true, false]);
  assert.deepEqual(['11:59', '12:00', '13:00'].map(time => isQuiet({ on: true, from: '12:00', to: '13:00' }, at(`2026-12-28T${time}:00`))), [false, true, false]);
  const days = { on: false, from: '22:00', to: '07:00', holidays: true };
  assert.equal(isQuiet(days, at('2026-12-28T10:00:00')), false);
  assert.equal(isQuiet(days, at('2026-12-28T10:00:00'), true), true);
  assert.equal(isQuiet(days, at('2026-12-27T10:00:00')), true);
});

test('止めている時間は音とPCの通知だけを止め、画面には残す', async () => {
  const settings = load({ quiet: { on: true, from: '22:00', to: '07:00' }, kinds: { intake: { on: false } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(plain(settings.policy('schedule', { now: at('2026-12-28T23:00:00') })), { show: true, desktop: false, sound: false });
  assert.deepEqual(plain(settings.policy('intake', { now: at('2026-12-28T10:00:00') })), { show: false, desktop: false, sound: false });
});
