import test from 'node:test';
import assert from 'node:assert/strict';
import '../origin-links.js';
const { parse, build } = globalThis.WorkBoardOriginLinks;

test('作ったリンクは、同じ項目として読み戻せる', () => {
  for (const [kind, id] of [['task', '-Oabc_1'], ['schedule', 's1'], ['memo', 'm-1'], ['document', 'p-1.d-2']]) {
    const url = new URL(build('https://example.test/board/', '部屋 1', kind, id));
    assert.equal(url.searchParams.get('room'), '部屋 1');
    assert.deepEqual(parse(url.searchParams.get('open')), { kind, id });
  }
});
test('知らない種類、番号の足りない文書、余分な区切りは開かない', () => {
  assert.equal(build('https://example.test/', 'r', 'todo', 'x'), '');
  assert.deepEqual(parse('due.2026-12-29'), { kind: 'due', id: '2026-12-29' });
  for (const value of [null, '', 'due.today', 'todo.x', 'task.', 'task.a.b', 'document.a', 'document.a.b.c', 'task']) assert.equal(parse(value), null);
});
