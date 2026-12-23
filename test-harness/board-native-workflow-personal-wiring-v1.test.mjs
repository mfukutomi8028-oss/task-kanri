import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.WORKFLOW_SOURCE||new URL('../workflow-v152.js',import.meta.url),'utf8');
function extract(name){
  const m=new RegExp('^  async function '+name+'\\(','m').exec(source);
  if(!m)throw Error('Missing '+name);
  const e=source.indexOf('\n  }',m.index);
  return source.slice(m.index,e+4);
}
const code=['writeReminder','markInboxRead','markAllInboxRead'].map(extract).join('\n');
function fixture(formal=true){
  const calls=[],legacy=[];let active=true;
  const data={inbox:{alice:{a:{readAt:0},b:{readAt:9},c:{readAt:0}}}};
  const plain=v=>JSON.parse(JSON.stringify(v));
  const ctx=vm.createContext({formal,scopeCurrent:()=>active,currentUser:()=> 'Alice',userKey:name=>name==='Alice'?'alice':'',data,normalizeReadAt:v=>Number(v)||0,
    Base:{writeScopedPersonal:async(...args)=>{calls.push(plain(args));return {ok:true};}},
    reminderPersistence:{write:async(...args)=>{legacy.push(['reminder',...plain(args)]);return {ok:true};}},inboxReadPersistence:{write:async(...args)=>{legacy.push(['inbox',...plain(args)]);return {ok:true};}}});
  vm.runInContext(code,ctx);
  return {calls,legacy,ctx,retire:()=>{active=false;}};
}
test('formal reminder and read operations route through the exact scoped command',async()=>{
  const f=fixture();const draft={at:2000,note:'New'};assert.equal((await f.ctx.writeReminder('task-a',draft,'Alice',null)).ok,true);assert.equal((await f.ctx.markInboxRead('a',true,'Alice',0)).ok,true);assert.deepEqual(f.calls,[['reminder','task-a',draft,'Alice',null,null],['inbox-read','a',true,'Alice',0]]);assert.deepEqual(f.legacy,[]);
});
test('bulk read uses only current user and existing unread IDs',async()=>{
  const f=fixture();assert.equal((await f.ctx.markAllInboxRead('Bob')).ok,false);assert.equal(f.calls.length,0);const result=await f.ctx.markAllInboxRead();assert.equal(result.ok,true);assert.equal(result.count,2);assert.deepEqual(f.calls,[['inbox-read','a',true,'Alice',0],['inbox-read','c',true,'Alice',0]]);
});
test('retired formal scope does not invoke either persistence route',async()=>{
  const f=fixture();f.retire();assert.equal((await f.ctx.writeReminder('task-a',null)).ok,false);assert.equal((await f.ctx.markInboxRead('a')).ok,false);assert.equal((await f.ctx.markAllInboxRead()).ok,false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.legacy,[]);
});
test('unsigned entry retains the original existing adapters',async()=>{
  const f=fixture(false);assert.equal((await f.ctx.writeReminder('task-a',null,'Alice',null)).ok,true);assert.equal((await f.ctx.markInboxRead('a',true,'Alice',0)).ok,true);assert.deepEqual(f.legacy,[['reminder','task-a',null,'alice',null,true],['inbox','a',true,'alice',0,true]]);assert.deepEqual(f.calls,[]);
});
