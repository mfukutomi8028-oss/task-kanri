import test from 'node:test';
import assert from 'node:assert/strict';
import * as batch from '../board-schedule-batch-v1.mjs';
import {planFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Keep',relatedTaskId:'',revision:4};
const item=(id,day,series='native-batch-v1-a')=>({...source,id,startAt:day+'T01:00:00.000Z',endAt:day+'T02:00:00.000Z',recurrenceSeriesId:series,recurrenceDate:series?day:'',revision:0,createdAt:30,updatedAt:30,createdBy:'Alice',updatedBy:'Alice'});
const a=item('a','2026-12-14'),b=item('b','2026-12-15');
const plan=(overrides={})=>planFormalScheduleBatch({scope,source,sourceIsDraft:false,items:[a,b],...overrides});
const path='rooms/room-a/';

test('two copies produce exact new schedule leaves and one immutable-intent receipt',()=>{
 const result=plan();assert.equal(result.ok,true);
 assert.deepEqual(result.createdIds,['a','b']);
 assert.deepEqual(result.patch,{[path+'schedules/a']:{...a,revision:1},[path+'schedules/b']:{...b,revision:1},[path+'scheduleBatchV1/native-batch-v1-a']:{actorUid:'alice',sourceId:'source',sourceRevision:4,seriesId:'native-batch-v1-a',firstId:'a',secondId:'b',items:{a:{slot:'s0',date:'2026-12-14'},b:{slot:'s1',date:'2026-12-15'}},slots:{s0:'a',s1:'b'},days:{'2026-12-14':'a','2026-12-15':'b'}}});
 assert.equal(a.revision,0);result.patch[path+'schedules/a'].title='Changed';assert.equal(a.title,'Meeting');
});
test('single copy preserves the source link without assigning a recurrence series',()=>{
 const linked={...source,relatedTaskId:'task-a'},one={...item('a','2026-12-14',''),relatedTaskId:'task-a'};
 const result=plan({source:linked,items:[one]});assert.equal(result.ok,true);
 assert.deepEqual(result.patch[path+'scheduleBatchV1/a'],{actorUid:'alice',sourceId:'source',sourceRevision:4,seriesId:'',firstId:'a',secondId:'',items:{a:{slot:'s0',date:''}},slots:{s0:'a'},days:{single:'a'}});
 assert.equal(result.patch[path+'schedules/a'].relatedTaskId,'task-a');
});
test('new form batch records no source and keeps the draft unmodified',()=>{
 const draft={...source,revision:0};const result=plan({source:draft,sourceIsDraft:true});assert.equal(result.ok,true);
 assert.equal(result.patch[path+'scheduleBatchV1/native-batch-v1-a'].sourceId,'');assert.equal(result.patch[path+'scheduleBatchV1/native-batch-v1-a'].sourceRevision,0);assert.equal(draft.revision,0);
});
test('unapproved scope, viewer, invalid identity and malformed path are rejected',()=>{
 for(const bad of [{...scope,role:'viewer'},{...scope,status:'locked'},{...scope,uid:'__proto__'},{...scope,roomId:'room/a'},{...scope,displayName:'Alice Smith'}])assert.equal(plan({scope:bad}).ok,false);
});
test('invalid source revision and arbitrary link or content changes are rejected',()=>{
 for(const input of [{source:{...source,revision:0}},{source:{...source,revision:4.5}},{source:{...source,revision:0,relatedTaskId:'task-a'},sourceIsDraft:true,items:[{...a,relatedTaskId:'task-a'},{...b,relatedTaskId:'task-b'}]},{items:[a,{...b,title:'Changed'}]},{items:[a,{...b,relatedTaskId:'task-a'}]},{items:[a,{...b,updatedBy:'Bob'}]},{items:[a,{...b,createdAt:-1}]}])assert.equal(plan(input).ok,false);
});
test('duplicate or unsafe IDs, duplicate dates, mixed series, invalid time and excessive batches fail closed',()=>{
 for(const items of [[],[a,{...b,id:'a'}],[a,{...b,id:'source'}],[a,{...b,id:'__proto__'}],[a,{...b,id:'native-batch-v1-a'}],[a,{...b,recurrenceDate:a.recurrenceDate}],[a,{...b,recurrenceDate:'2026-02-30'}],[a,{...b,recurrenceSeriesId:'native-batch-v1-b'}],[a,{...b,endAt:b.startAt}],[a,{...b,revision:1}],[a]])assert.equal(plan({items}).ok,false);
});
test('the existing 200 occurrence limit applies before constructing a patch',()=>{
 const records=Array.from({length:201},(_,i)=>item('target-'+i,new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10)));
 assert.equal(plan({items:records.slice(0,200)}).createdIds.length,200);
 assert.equal(plan({items:records}).ok,false);
});

test('legacy and new series namespaces are disjoint and reserved IDs cannot become schedule records',()=>{
 assert.equal(plan({items:[{...a,recurrenceSeriesId:'copy-old'},{...b,recurrenceSeriesId:'copy-old'}]}).ok,false);
 assert.equal(plan({items:[a,{...b,id:'native-batch-v1-other'}]}).ok,false);
});
test('200 declared targets occupy distinct bounded slots and date keys',()=>{
 const records=Array.from({length:200},(_,i)=>item('target-'+i,new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10)));
 const receipt=plan({items:records}).patch[path+'scheduleBatchV1/native-batch-v1-a'];
 assert.equal(Object.keys(receipt.slots).length,200);assert.equal(receipt.slots.s199,'target-199');
 assert.equal(receipt.items['target-199'].slot,'s199');assert.equal(receipt.days['2027-07-19'],'target-199');
 assert.equal(Object.hasOwn(receipt.slots,'s200'),false);
});
test('initial migration reports reserved schedule IDs, series IDs and existing receipts without disclosing values',()=>{
 const legacy={schedules:{old:{id:'old',recurrenceSeriesId:'copy-old'}}};
 assert.deepEqual(batch.auditInitialScheduleBatchNamespace(legacy),{status:'CLEAR',issues:{}});
 const collided={schedules:{'native-batch-v1-collision':{id:'native-batch-v1-collision',recurrenceSeriesId:''},old:{id:'old',recurrenceSeriesId:'native-batch-v1-occupied'}},scheduleBatchV1:{old:{}}};
 assert.deepEqual(batch.auditInitialScheduleBatchNamespace(collided),{status:'REVIEW',issues:{reservedScheduleIds:1,reservedSeriesIds:1,initializedReceipts:1}});
});

// The Rules, not the client planner, establish existence and room ownership.
test('linked draft batch retains the selected task and exact receipt without touching the task',()=>{
 const draft={...source,id:'draft',revision:0,relatedTaskId:'task-a'};
 const items=[a,b].map(row=>({...row,relatedTaskId:draft.relatedTaskId}));
 const result=plan({source:draft,sourceIsDraft:true,items});assert.equal(result.ok,true);
 assert.deepEqual(result.createdIds,['a','b']);
 assert.deepEqual(Object.keys(result.patch),[path+'schedules/a',path+'schedules/b',path+'scheduleBatchV1/native-batch-v1-a',path+'taskRefsV1/task-a/schedules/a',path+'taskRefsV1/task-a/schedules/b']);
 assert.deepEqual(result.patch[path+'schedules/a'],{...items[0],revision:1});
 assert.deepEqual(result.patch[path+'schedules/b'],{...items[1],revision:1});
 assert.deepEqual(result.patch[path+'scheduleBatchV1/native-batch-v1-a'],{actorUid:'alice',sourceId:'',sourceRevision:0,seriesId:'native-batch-v1-a',firstId:'a',secondId:'b',items:{a:{slot:'s0',date:'2026-12-14'},b:{slot:'s1',date:'2026-12-15'}},slots:{s0:'a',s1:'b'},days:{'2026-12-14':'a','2026-12-15':'b'}});
 assert.equal(draft.revision,0);assert.ok(items.every(row=>row.revision===0));
});
test('linked draft batch with one occurrence preserves an independent schedule',()=>{
 const draft={...source,id:'draft',revision:0,relatedTaskId:'task-a'},one={...item('a','2026-12-14',''),relatedTaskId:'task-a'};
 const result=plan({source:draft,sourceIsDraft:true,items:[one]});assert.equal(result.ok,true);
 assert.deepEqual(result.patch[path+'schedules/a'],{...one,revision:1});
 assert.deepEqual(result.patch[path+'scheduleBatchV1/a'],{actorUid:'alice',sourceId:'',sourceRevision:0,seriesId:'',firstId:'a',secondId:'',items:{a:{slot:'s0',date:''}},slots:{s0:'a'},days:{single:'a'}});
});
test('linked draft batch rejects malformed task paths and mismatched target links',()=>{
 const draft={...source,id:'draft',revision:0,relatedTaskId:'task-a'};
 for(const id of ['task/a','__proto__','constructor','prototype','a'.repeat(129)]){
  assert.equal(plan({source:{...draft,relatedTaskId:id},sourceIsDraft:true,items:[a,b].map(row=>({...row,relatedTaskId:id}))}).ok,false);
 }
 for(const wrong of ['','task-b'])assert.equal(plan({source:draft,sourceIsDraft:true,items:[{...a,relatedTaskId:'task-a'},{...b,relatedTaskId:wrong}]}).ok,false);
});
