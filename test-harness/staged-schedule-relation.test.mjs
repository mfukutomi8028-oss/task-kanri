import test from 'node:test';
import assert from 'node:assert/strict';
import {planStagedScheduleWrite as write,reviewStagedScheduleIntent as review,projectStagedScheduleEditor as project,validStagedScheduleIntent as valid,reviewStagedScheduleDeletion as reviewDelete} from '../security/staged-schedule-write.mjs';
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const values={title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'Room',memo:'Memo'};
const old={id:'old',...values,assignee:'Alice',category:'Meeting',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:4,createdAt:100,createdBy:'Bob',updatedAt:200,updatedBy:'Bob'};
const relation={taskId:'task-a',expectedTaskRevision:4};
const unlink={taskId:'',expectedTaskRevision:null};
const create={kind:'create',requestId:'create1',...values,relation};
const update={kind:'update',requestId:'edit1',scheduleId:'old',expectedRevision:4,...values};
const room=()=>({access:{members:{alice:'editor',viewer:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},viewer:{approved:true,displayName:'Viewer'}},meta:{users:['Alice','Bob'],categories:['Meeting']}},shared:{tasks:{'task-a':{id:'task-a',title:'Task A',revision:4},'task-b':{id:'task-b',title:'Task B',revision:4}},schedules:{},knowledge:{k:{title:'Keep'}}},personal:{viewer:{todos:{p:{text:'Keep'}}}},operations:{other:{keep:true}}});
const plan=(r,i,uid='alice')=>{const before=structuredClone(r),result=write(r,i,{uid,now:2000});assert.deepEqual(r,before);return result;};
const preview=(r,i,s=scope)=>{const before=structuredClone(r),result=review(r.shared.schedules,r.internal.meta,i,s,r.shared.tasks);assert.deepEqual(r,before);return result;};
const deny=(r,i,uid)=>assert.equal(plan(r,i,uid).action,'deny');
const withOld=(patch={})=>{const r=room();r.shared.schedules.old={...old,...patch};return r;};
test('create linked schedule changes neither task nor private data',()=>{
 const r=room();assert.equal(valid(create),true);assert.deepEqual(preview(r,create),{status:'clear',conflicts:[]});
 const result=plan(r,create);assert.equal(result.action,'commit');const saved=result.room.shared.schedules[result.scheduleId];assert.equal(saved.relatedTaskId,'task-a');assert.equal(saved.revision,1);assert.equal(saved.createdBy,'Alice');assert.deepEqual(result.room.shared.tasks,r.shared.tasks);assert.deepEqual(result.room.personal,r.personal);assert.deepEqual(result.room.shared.knowledge,r.shared.knowledge);
});
test('link-only, unchanged link edit and explicit unlink preserve canonical task',()=>{
 const r=withOld();const linked=plan(r,{...update,relation});assert.equal(linked.action,'commit');assert.equal(linked.room.shared.schedules.old.relatedTaskId,'task-a');assert.equal(linked.revision,5);assert.ok(linked.room.shared.schedules.old.lastChange.details.length);
 const edited=plan(linked.room,{...update,requestId:'edit2',expectedRevision:5,memo:'Changed'});assert.equal(edited.action,'commit');assert.equal(edited.room.shared.schedules.old.relatedTaskId,'task-a');
 const removed=plan(edited.room,{...update,requestId:'unlink1',expectedRevision:6,memo:'Changed',relation:unlink});assert.equal(removed.action,'commit');assert.equal(removed.room.shared.schedules.old.relatedTaskId,'');assert.equal(removed.revision,7);assert.deepEqual(removed.room.shared.tasks,r.shared.tasks);assert.deepEqual(removed.room.personal,r.personal);
});
test('linked projection emits only minimal metadata and refuses unsupported records',()=>{
 const r=withOld({relatedTaskId:'task-a'});assert.deepEqual(project(r.shared.schedules.old,'old',r.shared.tasks),{revision:4,assignee:'Alice',category:'Meeting',location:'Room',memo:'Memo',relatedTaskId:'task-a'});
 for(const patch of [{relatedTaskId:'missing'},{recurrenceSeriesId:'series'},{recurrenceDate:'2026-12-04'},{extension:true}]){const q=withOld({relatedTaskId:'task-a',...patch});assert.equal(project(q.shared.schedules.old,'old',q.shared.tasks),null);deny(q,{...update,memo:'Changed'});}
 assert.equal(project(r.shared.schedules.old,'old'),null);assert.deepEqual(project(old,'old'),{revision:4,assignee:'Alice',category:'Meeting',location:'Room',memo:'Memo'});
});
test('new association is revalidated against the same room task revision',()=>{
 const r=room();assert.deepEqual(preview(r,create),{status:'clear',conflicts:[]});r.shared.tasks['task-a'].revision=5;assert.deepEqual(preview(r,create),{status:'conflict'});deny(r,create);
 for(const patch of [null,{id:'other',title:'Task A',revision:4},{title:'',revision:4},{title:'Task A',revision:-1}]){const q=room();q.shared.tasks['task-a']=patch;deny(q,create);assert.deepEqual(preview(q,create),{status:'conflict'});}
 const missing=room();delete missing.shared.tasks['task-a'];deny(missing,create);const dangling=withOld({relatedTaskId:'missing'});deny(dangling,{...update,relation:unlink});
 const unknown=withOld({extension:true});deny(unknown,{...update,relation});
});
test('malformed relation, caller authority and linked deletion fail closed',()=>{
 for(const bad of [null,{},[],{taskId:'../task',expectedTaskRevision:4},{taskId:'__proto__',expectedTaskRevision:4},{taskId:'task-a',expectedTaskRevision:null},{taskId:'',expectedTaskRevision:4},{taskId:'task-a',expectedTaskRevision:Number.MAX_SAFE_INTEGER},{...relation,roomId:'room-b'}]){const command={...create,relation:bad};assert.equal(valid(command),false);deny(room(),command);}
 const r=room();deny(r,create,'viewer');r.internal.identities.alice.suspendedAt=100;deny(r,create);
 const made=plan(room(),create);assert.equal(made.action,'commit');const del={kind:'delete',requestId:'del1',scheduleId:made.scheduleId,expectedRevision:1};deny(made.room,del);assert.deepEqual(reviewDelete(made.room,del,scope),{status:'conflict'});assert.equal(valid({...del,relation:unlink}),false);
});
test('relation-bearing overlap approval binds exact task and captured revision',()=>{
 const r=withOld();const result=preview(r,create);assert.equal(result.status,'overlap');assert.match(result.confirmation,/^[a-f0-9]{64}$/);const {relation:ignored,...legacy}=create;assert.notEqual(result.confirmation,preview(r,legacy).confirmation);
 const approved={...create,overlapApproval:result.confirmation};assert.equal(plan(r,approved).action,'commit');deny(r,{...approved,relation:{taskId:'task-b',expectedTaskRevision:4}});r.shared.tasks['task-a'].revision=5;deny(r,approved);deny(r,{...approved,relation:{taskId:'task-a',expectedTaskRevision:5}});
});
test('new relation receipt is historical and does not revalidate a replay as a new write',()=>{
 const made=plan(room(),create);assert.equal(made.action,'commit');const r=made.room;r.shared.tasks['task-a'].revision=5;assert.deepEqual(plan(r,create),{action:'replayed',scheduleId:made.scheduleId,revision:1});deny(r,{...create,relation:{taskId:'task-b',expectedTaskRevision:4}});
});
test('historical v1 and v2 receipt digests remain byte compatible',()=>{
 const id='formalSchedule_f193af5dc4c6b4fbb6d11c72d10e2be449c04f6e96ff9ce3426fec1aa9d24eec';
 for(const [extra,digest] of [[{},'26523515500fa60e2014b64257234a4a90331875de9b9b43ee03fa3378a07721'],[{assignment:{assignee:'Bob',category:'Meeting'}},'85edcdf47ce707c572beddea8c86905617e8b94777ee73371152df7dc2b287f3']]){
  const r=room(),command={kind:'create',requestId:'receipt1',...values,...extra};r.shared.schedules[id]={...old,id,revision:1};r.operations.scheduleWrites={alice:{receipt1:{kind:'create',scheduleId:id,revision:1,digest,authorUid:'alice',committedAt:1000}}};assert.deepEqual(plan(r,command),{action:'replayed',scheduleId:id,revision:1});
 }
});
