import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as batch from '../board-schedule-batch-v1.mjs';

const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const between=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert.ok(start>=0&&end>start);return source.slice(start,end);};
const code=between('async function transactionRecord(','// Formal shared writes')+
  between('async function persistKnowledge(','async function createKnowledgeFromTask(')+
  between('async function persistSchedule(','async function deleteSchedule(');
const schedule={id:'s-1',title:'Meeting',startAt:'2026-12-12T01:00:00.000Z',endAt:'2026-12-12T02:00:00.000Z',assignee:'Alice',category:'General',location:'',memo:'',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',createdAt:100,createdBy:'Bob',updatedAt:101,updatedBy:'Alice',revision:3,lastChange:{label:'',summary:'',details:[]}};
const knowledge={id:'k-1',taskId:'t-1',title:'Guide',summary:'',symptom:'',action:'Procedure',checkpoint:'',author:'Bob',createdAt:100,revision:4};
function fixture(current,{role='editor',ready='ready',collectionReady='ready',mode='remote-online',retry,retire=false,after=false}={}){
  const calls=[],writes=[],paint=[],atomic=[];let live=true;const db={};
  const state={db,deleteBaseRoot:{schedules:current?.id===schedule.id?{[current.id]:current}:{}},connectionMode:mode,collectionState:{formalWrites:ready,tasks:'ready',schedules:collectionReady,knowledge:collectionReady}};
  const c=vm.createContext({state,ROOM_ID:'demo-room',accountScope:{uid:'alice',role,displayName:'Alice'},boardScopeCurrent:()=>live,
    normalizeRevision:v=>Number.isSafeInteger(v)&&v>=0?v:0,
    executeWrite:async(_kind,_id,fn)=>{try{return {ok:true,...await fn()};}catch(e){return {ok:false,error:e.message};}},
    ref:(d,path)=>{assert.equal(d,db);return path;},
    runTransaction:async(path,reduce,options)=>{calls.push({path,applyLocally:options?.applyLocally});if(retire)live=false;let next=reduce(current);if(retry!==undefined)next=reduce(retry);if(next===undefined)return {committed:false,snapshot:{val:()=>current}};writes.push(JSON.parse(JSON.stringify(next)));if(after)live=false;return {committed:true,snapshot:{val:()=>next}};},
    scheduleTaskRefPatch:batch.scheduleTaskRefPatch,
    update:async(path,patch)=>{assert.equal(path,undefined);atomic.push(JSON.parse(JSON.stringify(patch)));if(after)live=false;},
    applyCommittedResult:x=>paint.push(x)});
  vm.runInContext(code,c);
  return {calls,writes,paint,atomic,s:(item,options)=>c.persistSchedule(item,options),k:item=>c.persistKnowledge(item),record:(...args)=>c.transactionRecord(...args)};
}
test('ordinary schedule creation and update use exact leaf with detached input and correct revision',async()=>{
  const f=fixture(schedule),draft={...schedule,title:'Changed'};
  assert.equal((await f.s(draft)).ok,true);assert.deepEqual(f.calls,[{path:'rooms/demo-room/schedules/s-1',applyLocally:false}]);assert.deepEqual(f.writes,[{...draft,revision:4}]);assert.equal(draft.revision,3);assert.equal(f.paint.length,0);
  const created={...schedule,revision:0,createdBy:'Alice'};const g=fixture(null);assert.equal((await g.s(created,{create:true})).ok,true);assert.deepEqual(g.writes,[{...created,revision:1}]);
});
test('existing knowledge can be edited by a different approved editor without changing original author',async()=>{
  const f=fixture(knowledge),draft={...knowledge,action:'New procedure'};
  assert.equal((await f.k(draft)).ok,true);assert.deepEqual(f.calls,[{path:'rooms/demo-room/knowledge/k-1',applyLocally:false}]);assert.deepEqual(f.writes,[{...draft,revision:5}]);assert.equal(f.paint.length,0);
});
test('schedule cannot accidentally create, overwrite collision, spoof actor or change relationship identities',async()=>{
  const existing={...schedule,revision:0};const create={...existing,createdBy:'Alice'};
  for(const [current,draft,options] of [[existing,create,{create:true}],[null,existing,{}],[null,{...create,relatedTaskId:'bad/path'},{create:true}],[schedule,{...schedule,relatedTaskId:'t-1'},{}],[schedule,{...schedule,recurrenceSeriesId:'series'},{}],[schedule,{...schedule,recurrenceDate:'2026-12-12'},{}],[schedule,{...schedule,createdBy:'Alice'},{}],[schedule,{...schedule,updatedBy:'Bob'},{}],[schedule,{...schedule,createdAt:200},{}]]){const f=fixture(current);assert.equal((await f.s(draft,options)).ok,false);assert.equal(f.writes.length,0);}
});
test('ordinary edit preserves already-linked schedule and recurrence identity',async()=>{
  const linked={...schedule,relatedTaskId:'t-1',recurrenceSeriesId:'series',recurrenceDate:'2026-12-12'};const f=fixture(linked);assert.equal((await f.s({...linked,memo:'note'})).ok,true);assert.deepEqual(f.writes,[{...linked,memo:'note',revision:4}]);
});
test('knowledge cannot create, delete, transfer authorship or relink through ordinary editor',async()=>{
  for(const draft of [{...knowledge,author:'Alice'},{...knowledge,taskId:'t-2'},{...knowledge,createdAt:200}]){const f=fixture(knowledge);assert.equal((await f.k(draft)).ok,false);assert.equal(f.writes.length,0);}
  const missing=fixture(null);assert.equal((await missing.k({...knowledge,revision:0})).ok,false);assert.equal(missing.writes.length,0);
  const f=fixture(knowledge);await assert.rejects(f.record('knowledge','k-1',0,()=>knowledge,{create:true}),/write-not-available/);await assert.rejects(f.record('knowledge','k-1',4,()=>null),/write-not-available/);assert.equal(f.writes.length,0);
});
test('schedule date bounds reject noncanonical, impossible or reversed ranges',async()=>{
  for(const patch of [{startAt:'2026-02-30T01:00:00.000Z'},{startAt:'2026-12-12T01:00:00+00:00'},{endAt:schedule.startAt},{endAt:'2026-12-12T00:00:00.000Z'}]){const f=fixture(schedule);assert.equal((await f.s({...schedule,...patch})).error,'invalid-input');assert.equal(f.writes.length,0);}
});
test('permission and collection readiness deny without requesting a transaction',async()=>{
  for(const options of [{role:'viewer'},{ready:'blocked'},{collectionReady:'loading'},{mode:'local-only'}]){const f=fixture(schedule,options);assert.equal((await f.s(schedule)).ok,false);assert.equal(f.calls.length,0);}
});
test('changed revision on retry and retired account stop stale writes or acknowledgement',async()=>{
  const f=fixture(schedule,{retry:{...schedule,revision:4}});assert.equal((await f.s(schedule)).error,'revision-or-relation-mismatch');assert.equal(f.writes.length,0);
  const b=fixture(knowledge,{retire:true});assert.equal((await b.k(knowledge)).error,'write-not-available');assert.equal(b.writes.length,0);
  const a=fixture(knowledge,{after:true});assert.equal((await a.k(knowledge)).error,'write-not-available');assert.equal(a.writes.length,1);assert.equal(a.paint.length,0);
});

// Only relationship-changing creation uses an atomic multi-path update.
test('linked schedule creation commits one record and backlink together',async()=>{
  const draft={...schedule,revision:0,createdBy:'Alice',relatedTaskId:'t-1'},f=fixture(null);
  assert.equal((await f.s(draft,{create:true})).ok,true);
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.atomic,[{'rooms/demo-room/schedules/s-1':{...draft,revision:1},'rooms/demo-room/taskRefsV1/t-1/schedules/s-1':true}]);assert.equal(draft.revision,0);assert.equal(f.paint.length,0);
});
test('linked schedule creation rejects a known ID collision and a retired acknowledgement',async()=>{
  const draft={...schedule,revision:0,createdBy:'Alice',relatedTaskId:'t-1'};
  const f=fixture({...draft,revision:1});assert.equal((await f.s(draft,{create:true})).ok,false);assert.equal(f.atomic.length,0);assert.equal(f.writes.length,0);
  const retired=fixture(null,{after:true});assert.equal((await retired.s(draft,{create:true})).error,'write-not-available');assert.equal(retired.atomic.length,1);assert.equal(retired.paint.length,0);
});
test('linked schedule creation does not allow unsafe IDs or recurrence identity injection',async()=>{
  const draft={...schedule,revision:0,createdBy:'Alice',relatedTaskId:'t-1'};
  for(const patch of [{relatedTaskId:'bad/path'},{relatedTaskId:'__proto__'},{relatedTaskId:'constructor'},{relatedTaskId:'prototype'},{relatedTaskId:'a'.repeat(129)},{recurrenceSeriesId:'series'},{recurrenceDate:'2026-12-12'}]){
    const f=fixture(null);assert.equal((await f.s({...draft,...patch},{create:true})).ok,false);assert.equal(f.writes.length,0);assert.equal(f.atomic.length,0);
  }
});
