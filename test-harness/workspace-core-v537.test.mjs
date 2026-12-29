import test from 'node:test';
import assert from 'node:assert/strict';
import { selectVisibleTodos } from '../workspace-core-v537.js';


test('shared ToDo selector delegates to the canonical revision-safe segments', () => {
  const now = new Date(2026,9,29,10,0,0).getTime();
  const yesterday = new Date(2026,9,28,10,0,0).getTime();
  const raw = {
    a:{id:'a',owner:'佐藤',text:'新しい未完了',order:1024,createdAt:20,revision:1,completed:false},
    b:{id:'b',owner:'佐藤',text:'先に表示する未完了',order:0,createdAt:10,revision:1,completed:false},
    c:{id:'c',owner:'佐藤',text:'本日完了',order:0,createdAt:5,revision:1,completed:true,completedAt:now},
    d:{id:'d',owner:'佐藤',text:'過去完了',order:0,createdAt:5,revision:1,completed:true,completedAt:yesterday},
    e:{id:'e',owner:'福冨',text:'別利用者',order:0,createdAt:4,revision:1,completed:false},
    bad:{id:'different',owner:'佐藤',text:'',order:-10,revision:1,completed:false}
  };
  const before=structuredClone(raw);
  assert.deepEqual(selectVisibleTodos(raw,'佐藤','2026-10-29').map(t=>t.id),['b','a','c','d']);
  assert.deepEqual(selectVisibleTodos(raw,'福冨','2026-10-29').map(t=>t.id),['e']);
  assert.deepEqual(raw,before);
  assert.deepEqual(selectVisibleTodos({},'佐藤','2026-10-29'),[]);
});
