import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../trouble-log.js', import.meta.url), 'utf8');
function load() {
  const storage = new Map(), listeners = {}, printed = [];
  const window = { WORK_BOARD_RELEASE: { version: '807' }, console: { warn: (...values) => printed.push(values), error() {} },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }, addEventListener: (type, run) => { listeners[type] = run; } };
  vm.runInNewContext(source, { window, Error, Date, String, JSON, Array, Object });
  return { log: window.WorkBoardTroubleLog, console: window.console, listeners, storage, printed };
}
const failure = (message, more = {}) => Object.assign(new TypeError(message), { stack: `TypeError: ${message}\n    at save (https://example.com/app.js?v=811:120:15)` }, more);

test('文章に入った件名・氏名・メールアドレスを残さない', () => {
  const { log, storage } = load();
  log.setScreen(() => 'タスク');
  log.add(failure('山田さんの「給与の相談」を保存できません a@example.com', { code: 'PERMISSION_DENIED' }));
  const [item] = log.read();
  assert.deepEqual([item.kind, item.at, item.view, item.version], ['TypeError PERMISSION_DENIED', 'app.js:120', 'タスク', '807']);
  assert.doesNotMatch([...storage.values()].join(), /山田|給与|example\.com/);
  assert.equal(log.describe({ name: '山田 の失敗', code: 'メモ' }).kind, 'Error');
});
test('続けて起きた同じ不具合は回数にし、全体は50件までにする', () => {
  const { log } = load();
  log.add(failure('a')); log.add(failure('b'));
  assert.deepEqual(log.read().map(item => item.count), [2]);
  for (let index = 0; index < 60; index += 1) log.add(Object.assign(new Error('x'), { stack: `at (a.js:${index}:1)` }));
  assert.equal(log.read().length, 50);
  assert.equal(log.read()[0].at, 'a.js:59');
});
test('起きたままのエラーと、案内して続けた失敗の両方を残し、元の表示も変えない', () => {
  const { log, listeners, console: page, printed } = load();
  listeners.error({ error: null, message: 'Script error.', filename: 'https://example.com/task-lazy.js?v=811', lineno: 7 });
  listeners.unhandledrejection({ reason: failure('b') });
  page.warn('保存できませんでした', new RangeError('c'));
  page.warn('ふつうの注意');
  assert.deepEqual(log.read().map(item => item.kind), ['RangeError', 'TypeError', 'Error']);
  assert.equal(log.read()[2].at, 'task-lazy.js:7');
  assert.equal(printed.length, 2);
});
