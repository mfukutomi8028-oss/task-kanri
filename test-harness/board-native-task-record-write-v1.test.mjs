import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const between=(a,b)=>{
  const start=source.indexOf(a),end=source.indexOf(b,start);
  assert.ok(start>=0&&end>start,'canonical writer source missing');
  return source.slice(start,end);
};
const code=between('async function transactionRecord(','// Formal shared writes')+
  between('async function transactionRoom(','async function persistKnowledge(')+
  between('function applyTaskDraft(','async function persistTaskWithScheduleLink(');
const path='rooms/demo-room/tasks/task-a';
const base={id:'task-a',revision:3,title:'Before',status:'open',recurrence:'none',createdBy:'Alice',createdAt:100,updatedBy:'Alice',updatedAt:101,knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:'',history:[]};
const draft={...base,title:'After',updatedAt:102};
function fixture({role='editor',current=base,mode='remote-online',ready='ready',retireBefore=false,retireAfter=false,retryWith,recurring=false}={}){
  const calls=[],writes=[],paint=[];let live=true;
  const db={};
  const state={db,tasksRef:'rooms/demo-room/tasks',roomRef:'rooms/demo-room',connectionMode:mode,collectionState:{formalWrites:ready,tasks:'ready'},tasks:[base],deleteBaseRoot:{tasks:{'task-a':base}},selectedId:'',todos:[]};
  const context=vm.createContext({state,ROOM_ID:'demo-room',accountScope:{uid:'alice',role,displayName:'Alice'},boardScopeCurrent:()=>live,
    normalizeRevision:v=>Number.isSafeInteger(v)&&v>=0?v:0,
    isCompletedStatus:v=>v==='done',appendHistory:(h,x)=>[...h,x],
    nextRecurringChild:()=>recurring?{id:'child',repeatDate:'2026-12-13',task:{id:'child',recurrenceRule:{generatedCount:2}}}:null,
    executeWrite:async(_kind,_id,fn)=>{try{return {ok:true,...await fn()};}catch(error){return {ok:false,error:error.message};}},
    ref:(database,target)=>{assert.equal(database,db);return target;},
    runTransaction:async(target,reduce,options)=>{
      calls.push({target,applyLocally:options?.applyLocally});
      if(retireBefore)live=false;
      const value=target===state.tasksRef?{'task-a':current}:current;
      let next=reduce(value);
      if(retryWith!==undefined)next=reduce(retryWith);
      if(next===undefined)return {committed:false,snapshot:{val:()=>value}};
      writes.push(JSON.parse(JSON.stringify(next)));
      if(retireAfter)live=false;
      return {committed:true,snapshot:{val:()=>next}};
    },applyCommittedResult:x=>paint.push(x)});
  vm.runInContext(code,context);
  return {calls,writes,paint,edit:(a=base,b=draft)=>context.commitTaskDraft('task-form',a,b),save:(task,options)=>context.persistTask(task,options),room:()=>context.transactionRoom(()=>({}),[]),record:(...args)=>context.transactionRecord(...args)};
}
test('ordinary task form edit uses one record transaction, never the parent, and no speculative UI merge',async()=>{
  const f=fixture();const result=await f.edit();
  assert.equal(result.ok,true);assert.deepEqual(f.calls,[{target:path,applyLocally:false}]);
  assert.deepEqual(f.writes,[{...draft,revision:4}]);assert.equal(f.paint.length,0);
});
test('task creation is explicit and cannot overwrite an existing revision-zero record',async()=>{
  const task={...base,revision:0};
  const f=fixture({current:null});assert.equal((await f.save(task,{create:true})).ok,true);
  assert.equal(f.writes[0].revision,1);assert.equal(task.revision,0);
  const collision=fixture({current:{...base,revision:0}});
  assert.equal((await collision.save(task,{create:true})).error,'revision-or-relation-mismatch');assert.equal(collision.writes.length,0);
  const missing=fixture({current:null});assert.equal((await missing.save(task)).error,'revision-or-relation-mismatch');assert.equal(missing.writes.length,0);
});
test('stale, malformed or wrong-ID existing record aborts without a write',async()=>{
  for(const current of [{...base,revision:4},{...base,revision:'3'},{...base,id:'other'},null]){
    const f=fixture({current});assert.equal((await f.edit()).error,'revision-or-relation-mismatch');assert.equal(f.writes.length,0);
  }
  const retry=fixture({retryWith:{...base,revision:4}});assert.equal((await retry.edit()).error,'revision-or-relation-mismatch');assert.equal(retry.writes.length,0);
});
test('viewer, blocked readiness and local fallback do not reach the database',async()=>{
  for(const options of [{role:'viewer'},{ready:'blocked'},{mode:'local-only'}]){
    const f=fixture(options);assert.equal((await f.edit()).ok,false);assert.equal(f.calls.length,0);assert.equal(f.paint.length,0);
  }
});
test('retirement before retry or after commit prevents an old UI acknowledgement',async()=>{
  const before=fixture({retireBefore:true});assert.equal((await before.edit()).error,'write-not-available');assert.equal(before.writes.length,0);
  const after=fixture({retireAfter:true});assert.equal((await after.edit()).error,'write-not-available');assert.equal(after.writes.length,1);assert.equal(after.paint.length,0);
});
test('new recurring child and changes to cross-record identity cannot be saved as a single record',async()=>{
  const recurring=fixture({recurring:true});assert.equal((await recurring.edit(base,{...draft,status:'done',recurrence:'daily'})).error,'write-not-available');assert.equal(recurring.writes.length,0);
  for(const key of ['knowledgeId','nextRecurringTaskId','recurringParentId','operationId']){
    const f=fixture();assert.equal((await f.edit(base,{...draft,[key]:'other'})).ok,false);assert.equal(f.writes.length,0);
  }
});
test('unproved room-root, unsupported collection and task deletion paths fail before remote mutation',async()=>{
  const f=fixture();await assert.rejects(f.room(),/write-not-available/);
  await assert.rejects(f.record('businessMemos','task-a',3,()=>draft),/write-not-available/);
  await assert.rejects(f.record('tasks','task-a',3,()=>null),/write-not-available/);
  assert.equal(f.writes.length,0);assert.equal(f.calls.length,1);
});
