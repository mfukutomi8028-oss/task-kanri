import test from 'node:test';
import assert from 'node:assert/strict';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';
const own='boardPrivateV1/room-a/alice/workflowV1';
const reminder={at:1000,note:'Keep',updatedAt:10};
const event={taskId:'task-a',type:'update',title:'Title',body:'Body',actor:'Bob',createdAt:5,readAt:0};
function fixture({enabled=true,role='viewer',before,after}={}){
  const scope=Object.freeze({status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role});
  let current=scope,allowed=enabled;
  const remote={reminders:{'task-a':{...reminder}},inbox:{'event-a':{...event}}},calls=[],changes=[],listeners=new Map();
  const sdk={ref:(_,path)=>path,onValue:(path,receive,fail)=>{listeners.set(path,{receive,fail});return()=>listeners.delete(path);},
    runTransaction:async(path,fn,options)=>{
      calls.push({path,options});
      const parts=path.slice(own.length+1).split('/');let parent=remote;for(const key of parts.slice(0,-1)){parent=parent[key];}
      const key=parts.at(-1);if(before)await before({remote,retire:()=>{current=null;}});
      const old=parent?.[key]??null;
      const first=fn(null);if(first===undefined)return {committed:false,snapshot:{val:()=>null}};
      const next=old===null?first:fn(structuredClone(old));
      if(next===undefined)return {committed:false,snapshot:{val:()=>old}};
      if(next===null)delete parent[key];else parent[key]=structuredClone(next);
      if(after)await after({remote,retire:()=>{current=null;}});
      return {committed:true,snapshot:{val:()=>next}};
    }};
  const api=createScopedWorkflowReader({scope,readScope:()=>current,db:{},sdk,onChange:v=>changes.push(v),canWrite:()=>allowed});
  api.start();listeners.get('rooms/room-a/workflowSharedV1').receive({val:()=>({})});
  const snapshot=()=>listeners.get(own)?.receive({val:()=>structuredClone(remote)});snapshot();
  return {api,remote,calls,changes,listeners,snapshot,retire:()=>{current=null;},block:()=>{allowed=false;}};
}
test('viewer saves one own reminder with expected value and no speculative presentation change',async()=>{
  const f=fixture();const count=f.changes.length;const result=await f.api.writeReminder('task-a',{at:2000,note:'Later'},'Alice',reminder);
  assert.equal(result.ok,true);assert.deepEqual(f.calls,[{path:own+'/reminders/task-a',options:{applyLocally:false}}]);assert.equal(f.remote.reminders['task-a'].at,2000);assert.equal(f.api.read().personal.reminders['task-a'].at,1000);assert.equal(f.changes.length,count);
  f.snapshot();assert.equal(f.api.read().personal.reminders['task-a'].at,2000);assert.equal(f.listeners.size,2);
});
test('create and clear own reminder preserve other private records',async()=>{
  const f=fixture();assert.equal((await f.api.writeReminder('new',{at:3000,note:''},'Alice',null)).ok,true);
  assert.equal((await f.api.writeReminder('task-a',null,'Alice',reminder)).ok,true);assert.equal(f.remote.reminders['task-a'],undefined);assert.equal(f.remote.reminders.new.at,3000);assert.deepEqual(f.remote.inbox['event-a'],event);
});
test('stale reminder and unexpected cold null do not remove newer or missing data',async()=>{
  const f=fixture({before:({remote})=>{remote.reminders['task-a']={at:5000,note:'Remote',updatedAt:12};}});
  const result=await f.api.writeReminder('task-a',null,'Alice',reminder);assert.equal(result.ok,false);assert.equal(result.conflict,true);assert.equal(f.remote.reminders['task-a'].at,5000);
  const g=fixture({before:({remote})=>{delete remote.reminders['task-a'];}});assert.equal((await g.api.writeReminder('task-a',{at:2000,note:'Do not restore'},'Alice',reminder)).ok,false);assert.equal(g.remote.reminders['task-a'],undefined);
});
test('read toggle changes only the existing own readAt leaf',async()=>{
  const f=fixture();const result=await f.api.markInboxRead('event-a',true,'Alice',0);assert.equal(result.ok,true);assert.deepEqual(f.calls,[{path:own+'/inbox/event-a/readAt',options:{applyLocally:false}}]);assert.ok(f.remote.inbox['event-a'].readAt>0);assert.deepEqual({...f.remote.inbox['event-a'],readAt:0},event);assert.equal(f.api.read().personal.inbox['event-a'].readAt,0);
  f.snapshot();assert.equal((await f.api.markInboxRead('event-a',false,'Alice',f.remote.inbox['event-a'].readAt)).ok,true);assert.equal(f.remote.inbox['event-a'].readAt,0);
});
test('read toggle rejects stale revision, absent event or missing readAt without recreation',async()=>{
  const f=fixture({before:({remote})=>{remote.inbox['event-a'].readAt=77;}});assert.equal((await f.api.markInboxRead('event-a',true,'Alice',0)).conflict,true);assert.equal(f.remote.inbox['event-a'].readAt,77);
  const g=fixture();assert.equal((await g.api.markInboxRead('unknown',true,'Alice',0)).ok,false);assert.equal(g.calls.length,0);
  delete g.remote.inbox['event-a'].readAt;g.snapshot();assert.equal((await g.api.markInboxRead('event-a',true,'Alice',0)).ok,false);assert.equal(g.calls.length,0);
});
test('foreign user, invalid id, malformed input and readiness block before dispatch',async()=>{
  const f=fixture();for(const [id,item,user] of [['task-a',{at:2000,note:''},'Bob'],['../task',{at:2000,note:''},'Alice'],['task-a',{at:NaN,note:''},'Alice'],['task-a',{at:2000,note:'x'.repeat(241)},'Alice']])assert.equal((await f.api.writeReminder(id,item,user,reminder)).ok,false);
  assert.equal((await f.api.markInboxRead('event-a',true,'Bob',0)).ok,false);f.block();assert.equal((await f.api.markInboxRead('event-a',true,'Alice',0)).ok,false);assert.equal(f.calls.length,0);
});
test('late retired scope cannot acknowledge a write or reveal prior private data',async()=>{
  const f=fixture({after:({retire})=>retire()});assert.equal((await f.api.writeReminder('task-a',null,'Alice',reminder)).ok,false);assert.deepEqual(f.api.read().personal,{});assert.equal(f.listeners.size,0);
});
const notice={taskId:'task-a',type:'assign',title:'Assigned',body:'Task',actor:'Bob',createdAt:20};
test('own notice is create-only, normalized and never replaces an existing read state',async()=>{
  const f=fixture();assert.equal((await f.api.createInboxEvent('new',{...notice,title:'t'.repeat(130),body:'b'.repeat(400),createdAt:Date.now()+9e9,extra:true},'Alice')).ok,true);
  const saved=f.remote.inbox.new;assert.deepEqual(Object.keys(saved).sort(),['actor','body','createdAt','readAt','taskId','title','type']);
  assert.equal(saved.title.length,120);assert.equal(saved.body.length,300);assert.equal(saved.readAt,0);assert.ok(saved.createdAt<=Date.now());
  assert.deepEqual(f.calls,[{path:own+'/inbox/new',options:{applyLocally:false}}]);
  assert.equal((await f.api.createInboxEvent('event-a',notice,'Alice')).conflict,true);assert.equal(f.calls.length,1);
  const g=fixture({before:({remote})=>{remote.inbox.raced={...event,readAt:9};}});
  assert.equal((await g.api.createInboxEvent('raced',notice,'Alice')).conflict,true);assert.equal(g.remote.inbox.raced.readAt,9);
});
test('own notice rejects another recipient, malformed data and an unavailable account',async()=>{
  const f=fixture();
  for(const [id,value,user] of [['n',notice,'Bob'],['bad/id',notice,'Alice'],['x'.repeat(181),notice,'Alice'],['n',{...notice,taskId:'a/b'},'Alice'],['n',{...notice,type:'update'},'Alice'],['n',{...notice,title:''},'Alice'],['n',{...notice,actor:''},'Alice'],['n',{...notice,createdAt:0},'Alice'],['n',{...notice,createdAt:NaN},'Alice'],['n',null,'Alice']])
    assert.equal((await f.api.createInboxEvent(id,value,user)).ok,false);
  f.block();assert.equal((await f.api.createInboxEvent('n',notice,'Alice')).error,'write-not-available');assert.equal(f.calls.length,0);
});
