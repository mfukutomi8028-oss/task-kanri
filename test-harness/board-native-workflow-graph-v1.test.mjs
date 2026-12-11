import test from 'node:test';
import assert from 'node:assert/strict';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';
const path='rooms/room-a/workflowSharedV1';
const privatePath='boardPrivateV1/room-a/alice/workflowV1';
function fixture({shared={},server=shared,role='editor',enabled=true,ready=true,known=['a','b','c','d','e'],after}={}){
  const scope=Object.freeze({status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role});
  let current=scope,remote=structuredClone(server);const listeners=new Map(),writes=[],changes=[];
  const sdk={ref:(_,p)=>p,onValue:(p,receive)=>{listeners.set(p,receive);return()=>listeners.delete(p);},runTransaction:async(p,fn,options)=>{
    writes.push({p,options});const kind=p.slice(path.length+1),old=structuredClone(remote[kind]??null),next=fn(old);
    if(next===undefined)return {committed:false,snapshot:{val:()=>old}};
    if(next===null)delete remote[kind];else remote[kind]=structuredClone(next);
    if(after)after(()=>{current=null;});
    return {committed:true,snapshot:{val:()=>structuredClone(next)}};
  }};
  const api=createScopedWorkflowReader({scope,readScope:()=>current,db:{},sdk,onChange:v=>changes.push(v),canWrite:()=>enabled,readTaskIds:()=>new Set(known)});
  api.start();if(ready){listeners.get(path)({val:()=>structuredClone(shared)});listeners.get(privatePath)({val:()=>({})});}
  const write=(kind,...args)=>{assert.equal(typeof api[kind],'function','Missing scoped '+kind+' command');return api[kind](...args);};
  return {api,write,writes,changes,listeners,remote:()=>remote,retire:()=>{current=null;},publish:()=>listeners.get(path)({val:()=>structuredClone(remote)})};
}
test('dependency addition preserves other tasks and waits for the original listener',async()=>{
  const shared={dependencies:{a:{b:true},c:{d:true}},archives:{e:{archivedAt:10}}},f=fixture({shared}),count=f.changes.length;
  assert.deepEqual(await f.write('writeDependencies','a',['b','c'],['b']),{ok:true});
  assert.deepEqual(f.writes,[{p:path+'/dependencies',options:{applyLocally:false}}]);
  assert.deepEqual(f.remote(),{dependencies:{a:{b:true,c:true},c:{d:true}},archives:{e:{archivedAt:10}}});
  assert.deepEqual(f.api.read().shared,shared);assert.equal(f.changes.length,count);f.publish();assert.deepEqual(f.api.read().shared,f.remote());assert.equal(f.listeners.size,2);
});
test('dependency cycle including a transitive path is rejected',async()=>{
  const f=fixture({shared:{dependencies:{b:{c:true},c:{a:true}}}});
  assert.equal((await f.write('writeDependencies','a',['b'],[])).ok,false);assert.equal(f.writes.length,0);
});
test('graph-level compare and swap rejects concurrent changes even in a different row',async()=>{
  const shared={dependencies:{a:{b:true}}},server={dependencies:{a:{b:true},c:{a:true}}},f=fixture({shared,server});
  assert.equal((await f.write('writeDependencies','a',['b','c'],['b'])).conflict,true);assert.deepEqual(f.remote(),server);
});
test('related tasks are changed in both directions with unrelated edges intact',async()=>{
  const shared={relations:{a:{b:true},b:{a:true,d:true},d:{b:true},c:{e:true},e:{c:true}}},f=fixture({shared});
  assert.equal((await f.write('writeRelations','a',['c'],['b'])).ok,true);
  assert.deepEqual(f.remote().relations,{a:{c:true},b:{d:true},d:{b:true},c:{a:true,e:true},e:{c:true}});
  assert.deepEqual(f.writes,[{p:path+'/relations',options:{applyLocally:false}}]);
});
test('relation removal clears reverse-only legacy edge and empty rows',async()=>{
  const f=fixture({shared:{relations:{b:{a:true}}}});
  assert.equal((await f.write('writeRelations','a',[],[])).ok,true);assert.deepEqual(f.remote(),{});
});
test('viewer, disabled, unready and retired scopes cannot change either graph',async()=>{
  for(const options of [{role:'viewer'},{enabled:false},{ready:false},{}]){
    const f=fixture(options);if(Object.keys(options).length===0)f.retire();
    for(const cmd of ['writeDependencies','writeRelations'])assert.equal((await f.write(cmd,'a',['b'],[])).ok,false);
    assert.equal(f.writes.length,0);
  }
});
test('stale expected list, malformed records, self-links, unknown keys and new orphan references fail closed',async()=>{
  const f=fixture({shared:{dependencies:{a:{b:true}}}});
  assert.equal((await f.write('writeDependencies','a',['c'],[])).conflict,true);
  for(const ids of [['a'],['missing'],['__proto__'],['b','b'],[1]])assert.equal((await f.write('writeDependencies','a',ids,['b'])).ok,false);
  assert.equal(f.writes.length,0);
  const g=fixture({shared:{relations:{a:{b:false}}}});assert.equal((await g.write('writeRelations','a',[],[])).ok,false);assert.equal(g.writes.length,0);
});
test('removing orphan edges is allowed without recreating a missing task',async()=>{
  const f=fixture({shared:{dependencies:{a:{missing:true}}}});
  assert.equal((await f.write('writeDependencies','a',[],['missing'])).ok,true);assert.deepEqual(f.remote(),{});
});
test('a retired scope cannot acknowledge an in-flight write',async()=>{
  const f=fixture({after:retire=>retire()});assert.equal((await f.write('writeRelations','a',['b'],[])).ok,false);assert.equal(f.api.read().state,'error');assert.equal(f.listeners.size,0);
});
