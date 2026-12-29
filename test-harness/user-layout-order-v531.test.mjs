import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const app = read('app.js');
const todoSync = read('todo-sync-v136.js');

test('new ToDo records are assigned the smallest order in both local and remote create flows', () => {
  assert.equal((app.match(/order: \(orders\.length \? Math\.min\(\.\.\.orders\) - 1024 : 0\)/g) || []).length, 2);
  assert.match(todoSync, /\.sort\(\(a, b\) => a\.order - b\.order/);
});
