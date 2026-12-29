import test from 'node:test';
import assert from 'node:assert/strict';
import '../origin-history.js';
const { step } = globalThis.WorkBoardOriginHistory;
const list = { view: 'today' }, tasks = { view: 'tasks' };
const detail = { view: 'today', panel: { kind: 'tasks', id: 'a' } }, other = { view: 'today', panel: { kind: 'tasks', id: 'b' } };
const follow = (...places) => places.reduce(({ entry, how }, place) => { const next = step(entry, place); return next ? { entry: next.entry, how: [...how, next.how] } : { entry, how }; }, { entry: null, how: [] });

test('画面を移ったときと詳細を開いたときだけ、履歴を増やす', () => {
  assert.deepEqual(follow(list, list, tasks, list).how, ['replaceState', 'pushState', 'pushState']);
  assert.deepEqual(follow(list, detail).how, ['replaceState', 'pushState']);
});
test('詳細の開け閉めを繰り返しても、履歴は1つしか増えない', () => {
  const { entry, how } = follow(list, detail, list, other, list);
  assert.equal(how.filter(name => name === 'pushState').length, 1);
  assert.equal(entry.doubled, true);
  assert.equal(entry.at, 1);
});
test('閉じた後に別の画面へ移ると、前の画面のすぐ次に並ぶ', () => {
  const { entry } = follow(list, detail, list, tasks);
  assert.deepEqual([entry.at, entry.doubled, entry.place.view], [1, false, 'tasks']);
});
