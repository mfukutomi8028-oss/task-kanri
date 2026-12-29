import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(await readFile(new URL('../origin-app-entry.js', import.meta.url), 'utf8'), { window, URL, Date, String, Object });
const taskOf = value => ({ ...window.WorkBoardOriginAppEntry.taskOf(value) });

test('共有の題名とリンクを、タスクの題名と内容にする', () => {
  assert.deepEqual(taskOf({ title: '点検のお知らせ', text: '', url: 'https://example.com/a' }), { title: '点検のお知らせ', desc: 'https://example.com/a' });
  assert.deepEqual(taskOf({ title: '点検', text: '詳しくは https://example.com/a', url: 'https://example.com/a' }), { title: '点検', desc: '詳しくは https://example.com/a' });
});
test('題名がなければ本文の最初の行、リンクだけならサイトの名前を使う', () => {
  assert.equal(taskOf({ text: 'https://example.com/a\n資料の確認\n続き' }).title, '資料の確認');
  assert.equal(taskOf({ text: 'https://example.com/a' }).title, 'example.com の確認');
  assert.deepEqual(taskOf({}), { title: '', desc: '' });
  assert.equal(taskOf({ title: 'あ'.repeat(200) }).title.length, 80);
});
