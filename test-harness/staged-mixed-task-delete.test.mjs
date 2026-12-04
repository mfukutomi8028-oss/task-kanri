import test from 'node:test';
import assert from 'node:assert/strict';
import * as taskModule from '../security/staged-task-lifecycle.mjs';
import {planStagedScheduleWrite as schedulePlan} from '../security/staged-schedule-write.mjs';
import {planStagedKnowledgeLifecycle as knowledgePlan} from '../security/staged-knowledge-lifecycle.mjs';

const {planStagedTaskLifecycle:taskPlan,reviewStagedTaskDeletion:reviewV1,reviewStagedTaskDeletionV2:reviewV2,planStagedTaskDeletionV2:planV2,validStagedTaskLifecycleIntent}=taskModule;
const time=1796263200000;
const scope={uid:'alice',roomId:'room-integration',role:'editor',displayName:'Alice',canWriteShared:true};
const admin={uid:'admin',roomId:scope.roomId,role:'admin',displayName:'Admin',canWriteShared:true};
const actor=(s=scope,now=time)=>({uid:s.uid,roomId:s.roomId,now});
const reviewTime=time+1000,commitTime=time+2000;
const values={title:'Guide',summary:'Body not projected',symptom:'Issue',action:'Fix',checkpoint:''};
const scheduled={title:'Keep this schedule',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',location:'Room',memo:'Schedule body not projected'};
function invoke(fn,r,...args){const before=structuredClone(r),result=fn(r,...args);assert.deepEqual(r,before);return result;}
function commit(fn,r,i,a){const result=invoke(fn,r,i,a);assert.equal(result.action,'commit',result.reason);return result;}
function setup({knowledge=true,unlinked=false,schedule=true}={}){
 const base={access:{members:{alice:'editor',admin:'admin',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},admin:{approved:true,displayName:'Admin'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{},knowledge:{},schedules:{}},personal:{alice:{todos:{keep:{title:'Private'}}}},operations:{}};
 const taskCreate={kind:'create',requestId:'targetTask',title:'Target task',description:'Task body not projected'};
 const task=commit(taskPlan,base,taskCreate,actor());const taskKey=task.taskKey;
 const unrelated=commit(taskPlan,task.room,{kind:'create',requestId:'otherTask',title:'Other task',description:''},actor());let room=unrelated.room;
 let scheduleId=null,knowledgeId=null,create=null,edit=null,unlink=null;
 if(schedule){const s=commit(schedulePlan,room,{kind:'create',requestId:'scheduleA',...scheduled,relation:{taskId:taskKey,expectedTaskRevision:1}},actor());room=s.room;scheduleId=s.scheduleId;}
 if(knowledge){
  create={kind:'create',requestId:'knowledgeA',taskKey,expectedTaskRevision:1,values};
  const c=commit(knowledgePlan,room,create,actor(admin,time+1));room=c.room;knowledgeId=c.knowledgeId;
  edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1,values:{...values,action:'Revised'}};
  room=commit(knowledgePlan,room,edit,actor(scope,time+2)).room;
  if(unlinked){unlink={kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:2};room=commit(knowledgePlan,room,unlink,actor(admin,time+3)).room;}
 }
 return {room,taskKey,scheduleId,knowledgeId,taskCreate,create,edit,unlink,otherTask:unrelated.taskKey,plain:{kind:'delete',requestId:'deleteTarget',taskKey,expectedRevision:room.shared.tasks[taskKey].revision}};
}
function review(r,plain,s=scope){assert.equal(typeof reviewV2,'function','missing combined review');return invoke(reviewV2,r,plain,s,reviewTime);}
function approval(f){const result=review(f.room,f.plain);assert.equal(result.status,'eligible',JSON.stringify(result));return {...f.plain,effectsApproval:result.confirmation};}
function write(r,i,s=scope,now=commitTime){assert.equal(typeof planV2,'function','missing combined planner');return invoke(planV2,r,i,s,now);}
function deny(r,i,s=scope){const result=write(r,i,s);assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);}

test('combined review projects minimal distinct knowledge and retained schedules; commit is one candidate',()=>{
 const f=setup(),r=review(f.room,f.plain);
 assert.equal(r.status,'eligible');assert.deepEqual(Object.keys(r).sort(),['confirmation','knowledge','schedules','status','task']);
 assert.deepEqual(r.knowledge,[{id:f.knowledgeId,title:'Guide',revision:2}]);
 assert.deepEqual(r.schedules,[{id:f.scheduleId,title:scheduled.title,startAt:scheduled.startAt,endAt:scheduled.endAt,revision:1}]);
 assert.deepEqual(r.task,{id:f.taskKey,title:'Target task',revision:3});
 assert.match(r.confirmation,/^[0-9a-f]{64}$/);assert.equal(JSON.stringify(r).includes('not projected'),false);
 const i={...f.plain,effectsApproval:r.confirmation},result=write(f.room,i),next=result.room;
 assert.equal(result.action,'commit',result.reason);assert.equal(result.revision,5);
 assert.equal(Object.hasOwn(next.shared.tasks,f.taskKey),false);assert.equal(Object.hasOwn(next.shared.knowledge,f.knowledgeId),false);
 assert.equal(next.shared.schedules[f.scheduleId].relatedTaskId,'');assert.equal(next.shared.schedules[f.scheduleId].revision,2);
 for(const [k,v] of Object.entries(scheduled))assert.equal(next.shared.schedules[f.scheduleId][k],v);
 assert.deepEqual(next.shared.tasks[f.otherTask],f.room.shared.tasks[f.otherTask]);assert.deepEqual(next.personal,f.room.personal);
 assert.equal(next.operations.taskLifecycleTombstones[f.taskKey],5);assert.equal(next.operations.taskKnowledgeArchives[f.taskKey].expectedRevision,3);
 assert.equal(JSON.stringify(next.operations.taskKnowledgeArchives).includes('not projected'),false);
 assert.deepEqual(write(next,i),{action:'replayed',taskKey:f.taskKey,revision:5});
 assert.deepEqual(invoke(knowledgePlan,next,f.create,actor(admin)),{action:'replayed',taskKey:f.taskKey,taskRevision:2,knowledgeId:f.knowledgeId,knowledgeRevision:1});
 assert.deepEqual(invoke(knowledgePlan,next,f.edit,actor()),{action:'replayed',taskKey:f.taskKey,taskRevision:3,knowledgeId:f.knowledgeId,knowledgeRevision:2});
 assert.deepEqual(invoke(taskPlan,next,f.taskCreate,actor()),{action:'replayed',taskKey:f.taskKey,revision:1});
});
test('historical-only mixed deletion preserves earlier terminal history and advances once',()=>{
 const f=setup({unlinked:true}),reviewed=review(f.room,f.plain);assert.equal(reviewed.status,'eligible');assert.deepEqual(reviewed.knowledge,[]);
 const i=approval(f),result=write(f.room,i);assert.equal(result.action,'commit',result.reason);assert.equal(result.revision,5);
 assert.deepEqual(result.room.operations.knowledgeWrites,f.room.operations.knowledgeWrites);
 assert.deepEqual(result.room.operations.knowledgeTombstones,f.room.operations.knowledgeTombstones);
 assert.deepEqual(write(result.room,i),{action:'replayed',taskKey:f.taskKey,revision:5});
 assert.deepEqual(invoke(knowledgePlan,result.room,f.unlink,actor(admin)),{action:'replayed',taskKey:f.taskKey,taskRevision:4,knowledgeId:f.knowledgeId,knowledgeRevision:3});
});
test('old schedule-only protocol stays compatible and cannot approve mixed deletion',()=>{
 const f=setup({knowledge:false}),r=invoke(reviewV1,f.room,f.plain,scope);assert.equal(r.status,'eligible');
 assert.deepEqual(Object.keys(r).sort(),['confirmation','schedules','status','task']);
 const i={...f.plain,scheduleUnlinkApproval:r.confirmation},result=invoke(taskPlan,f.room,i,actor());assert.equal(result.action,'commit',result.reason);assert.equal(result.revision,2);
 assert.deepEqual(invoke(taskPlan,result.room,i,actor()),{action:'replayed',taskKey:f.taskKey,revision:2});
 const mixed=setup(),v2=approval(mixed);
 assert.equal(validStagedTaskLifecycleIntent(v2),false);assert.equal(invoke(taskPlan,mixed.room,v2,actor()).action,'deny');
 assert.equal(invoke(taskPlan,mixed.room,{...mixed.plain,scheduleUnlinkApproval:v2.effectsApproval},actor()).action,'deny');
 deny(mixed.room,{...mixed.plain,effectsApproval:r.confirmation});deny(mixed.room,mixed.plain);
});
test('consent fails closed on same-revision change, new dependencies, mismatched scope and cancellation',()=>{
 const f=setup(),i=approval(f);
 for(const mutate of [r=>r.shared.tasks[f.taskKey].description='Changed',r=>r.shared.schedules[f.scheduleId].memo='Changed',r=>r.shared.knowledge[f.knowledgeId].action='Changed',r=>r.shared.schedules[f.scheduleId].relatedTaskId='',r=>r.personal.alice.todos.keep.taskId=f.taskKey,r=>r.internal.hidden={url:'https://example.invalid/'+f.taskKey},r=>r.personal.alice.todos.keep.knowledgeId=f.knowledgeId,r=>r.operations.knowledgeWrites.admin.unknown={taskKey:f.otherTask,other:f.taskKey}]){const r=structuredClone(f.room);mutate(r);deny(r,i);}
 for(const s of [{...scope,canWriteShared:false},{...scope,role:'admin'},{...scope,roomId:'different'},admin,{...scope,uid:'bob',role:'viewer',displayName:'Bob'}])deny(f.room,i,s);
 const revoked=structuredClone(f.room);revoked.internal.identities.alice.approved=false;deny(revoked,i);
 const original=structuredClone(f.room);review(f.room,f.plain);assert.deepEqual(f.room,original);
});
test('parent replay refuses corrupt schedule/knowledge evidence and resurrected or dangling task',()=>{
 const f=setup(),i=approval(f),result=write(f.room,i);assert.equal(result.action,'commit',result.reason);const next=result.room;
 for(const mutate of [r=>delete r.operations.taskKnowledgeArchives[f.taskKey],r=>r.operations.taskKnowledgeArchives[f.taskKey].chainDigest='0'.repeat(64),r=>r.operations.taskLifecycleWrites.alice.deleteTarget.unlinkReceiptDigest='0'.repeat(64),r=>r.operations.taskLifecycleTombstones[f.taskKey]++,r=>r.shared.tasks[f.taskKey]=f.room.shared.tasks[f.taskKey],r=>r.shared.schedules[f.scheduleId].relatedTaskId=f.taskKey,r=>r.personal.alice.todos.keep.note='Link '+f.taskKey,r=>delete r.operations.knowledgeTombstones[f.knowledgeId],r=>r.internal.identities.alice.approved=false]){const r=structuredClone(next);mutate(r);deny(r,i);}
 deny(next,{...i,effectsApproval:'0'.repeat(64)});deny(next,{...i,expectedRevision:i.expectedRevision+1});deny(next,i,admin);
 const later=commit(schedulePlan,next,{kind:'update',requestId:'laterSchedule',scheduleId:f.scheduleId,expectedRevision:2,...scheduled,memo:'Later update',relation:{taskId:f.otherTask,expectedTaskRevision:1}},actor(scope,commitTime+1));
 assert.deepEqual(write(later.room,i),{action:'replayed',taskKey:f.taskKey,revision:5});
});
test('unknown or private exact task references in knowledge ledger cannot be ignored wholesale',()=>{
 const f=setup(),i=approval(f);
 for(const mutate of [r=>r.operations.knowledgeWrites.admin.unknown={taskKey:f.otherTask,unknown:f.taskKey},r=>r.operations.knowledgeTombstones={unknown:{taskKey:f.otherTask,unknown:f.taskKey}},r=>r.personal.alice.todos.keep[f.taskKey]=true]){const r=structuredClone(f.room);mutate(r);deny(r,i);}
});
test('a newly linked schedule after review invalidates consent; a fresh review handles both',()=>{
 const f=setup(),i=approval(f),extra=commit(schedulePlan,f.room,{kind:'create',requestId:'scheduleB',...scheduled,title:'New linked schedule',startAt:'2026-12-05T03:00:00.000Z',endAt:'2026-12-05T04:00:00.000Z',relation:{taskId:f.taskKey,expectedTaskRevision:f.plain.expectedRevision}},actor(scope,reviewTime+1));
 deny(extra.room,i);
 const refreshed=review(extra.room,f.plain);assert.equal(refreshed.status,'eligible');assert.equal(refreshed.schedules.length,2);
 const result=write(extra.room,{...f.plain,effectsApproval:refreshed.confirmation});assert.equal(result.action,'commit',result.reason);
 for(const id of [f.scheduleId,extra.scheduleId])assert.equal(result.room.shared.schedules[id].relatedTaskId,'');
});
test('knowledge-only task deletion and exact retry work without a linked schedule',()=>{
 const f=setup({schedule:false}),r=review(f.room,f.plain);assert.equal(r.status,'eligible');assert.deepEqual(r.schedules,[]);
 const i={...f.plain,effectsApproval:r.confirmation},result=write(f.room,i);assert.equal(result.action,'commit',result.reason);assert.equal(result.revision,5);
 assert.deepEqual(result.room.shared.schedules,{});assert.deepEqual(write(result.room,i),{action:'replayed',taskKey:f.taskKey,revision:5});
});
test('a missing child schedule receipt invalidates the parent retry',()=>{
 const f=setup(),i=approval(f),result=write(f.room,i);assert.equal(result.action,'commit',result.reason);
 const r=structuredClone(result.room),entries=r.operations.scheduleWrites.alice;
 const children=Object.keys(entries).filter(k=>k.startsWith('taskUnlink_'));assert.equal(children.length,1);delete entries[children[0]];
 deny(r,i);
});

test('deletes a task with more than 50 complete knowledge lifecycles and preserves the oldest exact retries',()=>{
 const f=setup({knowledge:false});let room=f.room,oldest,oldestUnlink,oldestId;
 for(let i=1;i<=60;i++){
  const create={kind:'create',requestId:'cycleCreate'+i,taskKey:f.taskKey,expectedTaskRevision:2*i-1,values};
  const created=commit(knowledgePlan,room,create,actor(admin,time+2*i));
  const unlink={kind:'unlink',requestId:'cycleUnlink'+i,taskKey:f.taskKey,expectedTaskRevision:2*i,knowledgeId:created.knowledgeId,expectedKnowledgeRevision:1};
  room=commit(knowledgePlan,created.room,unlink,actor(scope,time+2*i+1)).room;
  if(i===1){oldest=create;oldestUnlink=unlink;oldestId=created.knowledgeId;}
 }
 const create={kind:'create',requestId:'lastCreate',taskKey:f.taskKey,expectedTaskRevision:121,values};
 const created=commit(knowledgePlan,room,create,actor(admin,time+122));room=created.room;
 const plain={...f.plain,expectedRevision:122},r=review(room,plain);
 assert.equal(r.status,'eligible');assert.deepEqual(r.knowledge,[{id:created.knowledgeId,title:'Guide',revision:1}]);
 const cmd={...plain,effectsApproval:r.confirmation},deleted=write(room,cmd);assert.equal(deleted.action,'commit',deleted.reason);assert.equal(deleted.revision,124);
 const next=deleted.room;assert.equal(Object.hasOwn(next.shared.tasks,f.taskKey),false);assert.equal(Object.hasOwn(next.shared.knowledge,created.knowledgeId),false);
 assert.equal(next.shared.schedules[f.scheduleId].relatedTaskId,'');assert.deepEqual(next.personal,f.room.personal);
 assert.equal(Object.keys(next.operations.knowledgeTombstones).length,61);
 assert.deepEqual(write(next,cmd),{action:'replayed',taskKey:f.taskKey,revision:124});
 assert.deepEqual(invoke(knowledgePlan,next,oldest,actor(admin)),{action:'replayed',taskKey:f.taskKey,taskRevision:2,knowledgeId:oldestId,knowledgeRevision:1});
 assert.deepEqual(invoke(knowledgePlan,next,oldestUnlink,actor(scope)),{action:'replayed',taskKey:f.taskKey,taskRevision:3,knowledgeId:oldestId,knowledgeRevision:2});
 const corrupt=structuredClone(next);delete corrupt.operations.knowledgeWrites.admin.cycleCreate1;deny(corrupt,cmd);
});

// Reproduce the capacity boundary using real planner state. The live task
// and its future archive are never persisted together by the parent writer.
function padRoomTo(room,bytes){
 const r=structuredClone(room);r.internal.syntheticCapacityPadding='';
 const used=Buffer.byteLength(JSON.stringify(r),'utf8');assert.ok(used<bytes);
 r.internal.syntheticCapacityPadding='x'.repeat(bytes-used);
 assert.equal(Buffer.byteLength(JSON.stringify(r),'utf8'),bytes);return r;
}
test('historical-only deletion fits the durable room bound without counting the replaced task and archive twice',()=>{
 const f=setup({unlinked:true,schedule:false}),room=padRoomTo(f.room,2097152-600),before=structuredClone(room);
 const reviewed=review(room,f.plain);assert.equal(reviewed.status,'eligible',JSON.stringify(reviewed));assert.deepEqual(reviewed.knowledge,[]);
 const command={...f.plain,effectsApproval:reviewed.confirmation},result=write(room,command);
 assert.equal(result.action,'commit',result.reason);assert.equal(result.revision,5);
 assert.ok(Buffer.byteLength(JSON.stringify(result.room),'utf8')<=2097152);
 assert.deepEqual(result.room.internal,room.internal);assert.deepEqual(result.room.personal,room.personal);assert.deepEqual(room,before);
 assert.deepEqual(write(result.room,command),{action:'replayed',taskKey:f.taskKey,revision:5});
 assert.deepEqual(invoke(knowledgePlan,result.room,f.unlink,actor(admin)),{action:'replayed',taskKey:f.taskKey,taskRevision:4,knowledgeId:f.knowledgeId,knowledgeRevision:3});
});
test('mixed deletion keeps the original room bound and rejects an oversized source before producing a candidate',()=>{
 const f=setup({unlinked:true,schedule:false}),i=approval(f),room=padRoomTo(f.room,2097153);
 assert.notEqual(review(room,f.plain).status,'eligible');deny(room,i);
});
test('mixed deletion still refuses a bounded source whose durable archive and receipts exceed the hard bound',()=>{
 const f=setup({unlinked:true,schedule:false}),i=approval(f),room=padRoomTo(f.room,2097152-64);
 assert.notEqual(review(room,f.plain).status,'eligible');deny(room,i);
});
