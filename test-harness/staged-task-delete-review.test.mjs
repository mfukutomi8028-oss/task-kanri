import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as lifecycle from '../security/staged-task-lifecycle.mjs';
import {planStagedScheduleWrite as schedule} from '../security/staged-schedule-write.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const actor={uid:'alice',roomId:'room-a',now:1796263200000};
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const id='formalTask_88def49031532ddc16c5a3f23d606815cb3a4dbddf0f3a3de85798c911a920fc';
const intent={kind:'delete',requestId:'deleteReviewA',taskKey:id,expectedRevision:1};
const command={kind:'create',requestId:'createA',title:'Target task',description:'Task body'};
const settings={users:['Alice','Bob','Admin'],categories:['Meeting']};
const empty=()=>({access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}},meta:settings},shared:{tasks:{peer:{title:'Peer',revision:2}},schedules:{},knowledge:{peer:{title:'Keep'}},taskStarts:{peer:{date:'2026-12-01'}}},personal:{bob:{todos:{p:{text:'Private'}}}},operations:{other:{keep:true}}});
function commit(result){assert.equal(result.action,'commit',result.reason);return result.room;}
function linked(room,requestId,title,startAt,endAt){return commit(schedule(room,{kind:'create',requestId,title,startAt,endAt,location:'Room',memo:'Keep memo',assignment:{assignee:'Bob',category:'Meeting'},relation:{taskId:id,expectedTaskRevision:1}},actor));}
const first='formalSchedule_'+hash(['alice','scheduleA']),second='formalSchedule_'+hash(['alice','scheduleB']);
function fixture(){let room=commit(lifecycle.planStagedTaskLifecycle(empty(),command,actor));assert.equal(room.shared.tasks[id].id,id);room=linked(room,'scheduleB','Afternoon','2026-12-04T05:00:00.000Z','2026-12-04T06:00:00.000Z');return linked(room,'scheduleA','Morning','2026-12-04T01:00:00.000Z','2026-12-04T02:00:00.000Z');}
function review(room,request=intent,who=scope){assert.equal(typeof lifecycle.reviewStagedTaskDeletion,'function','read-only task deletion review missing');const before=structuredClone(room),captured=structuredClone(request),result=lifecycle.reviewStagedTaskDeletion(room,request,who);assert.deepEqual(room,before);assert.deepEqual(request,captured);return result;}
function approved(room,request=intent,who=scope){const result=review(room,request,who);assert.equal(result.status,'eligible');assert.match(result.confirmation,/^[a-f0-9]{64}$/);return result;}
const conflict={status:'conflict'},unreviewed={status:'unreviewed'},forbidden={status:'forbidden'};
test('read-only review lists every affected schedule and preserves the existing delete fence',()=>{
 const room=fixture(),result=approved(room);const rows=[{id:first,title:'Morning',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',revision:1},{id:second,title:'Afternoon',startAt:'2026-12-04T05:00:00.000Z',endAt:'2026-12-04T06:00:00.000Z',revision:1}].sort((a,b)=>a.id<b.id?-1:1);
 assert.deepEqual(result,{status:'eligible',task:{id,title:'Target task',revision:1},schedules:rows,confirmation:result.confirmation});
 assert.equal(JSON.stringify(result).includes('Private'),false);assert.equal(JSON.stringify(result).includes('Keep memo'),false);assert.equal(JSON.stringify(result).includes('Task body'),false);
 assert.deepEqual(lifecycle.planStagedTaskLifecycle(room,intent,actor),{action:'deny',reason:'dependent-task'});assert.deepEqual(approved(room),result);
});
test('confirmation is stable under key reordering and unrelated edits',()=>{
 const room=fixture(),base=approved(room);const reverse=value=>Array.isArray(value)?value.map(reverse):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([k,v])=>[k,reverse(v)])):value;
 assert.deepEqual(approved(reverse(room)),base);room.shared.tasks.peer.title='Other task edited';room.personal.bob.todos.p.text='Other private edit';assert.deepEqual(approved(room),base);
});
test('confirmation binds selected full records, membership and exact command and scope',()=>{
 const room=fixture(),base=approved(room).confirmation;
 for(const change of [r=>r.shared.tasks[id].description='Same revision changed',r=>r.shared.tasks[id].updatedAt++,r=>r.shared.schedules[first].memo='Same revision changed',r=>r.shared.schedules[first].revision++,r=>delete r.shared.schedules[second],r=>r.shared.schedules[first].title='Changed title']){const r=structuredClone(room);change(r);assert.notEqual(approved(r).confirmation,base);}
 const third=linked(room,'scheduleC','Evening','2026-12-04T09:00:00.000Z','2026-12-04T10:00:00.000Z');assert.notEqual(approved(third).confirmation,base);
 assert.notEqual(approved(room,{...intent,requestId:'otherReview'}).confirmation,base);assert.notEqual(approved(room,intent,{...scope,roomId:'room-b'}).confirmation,base);
 assert.notEqual(approved(room,intent,{...scope,uid:'admin',role:'admin',displayName:'Admin'}).confirmation,base);
 const changed=structuredClone(room);changed.access.members.alice='admin';assert.notEqual(approved(changed,intent,{...scope,role:'admin'}).confirmation,base);
});
test('current role and approved identity must match the verified scope',()=>{
 const room=fixture();for(const s of [{...scope,role:'viewer'},{...scope,role:'admin'},{...scope,uid:'unknown'},{...scope,displayName:'Bob'},{...scope,canWriteShared:false}])assert.deepEqual(review(room,intent,s),forbidden);
 const changed=structuredClone(room);changed.internal.identities.alice.suspendedAt=0;assert.deepEqual(review(changed),forbidden);
 assert.deepEqual(review(room,intent,{...scope,roomId:'../bad'}),unreviewed);
 for(const bad of [{...intent,roomId:'other'},{...intent,kind:'status'},{...intent,requestId:'__proto__'},{...intent,expectedRevision:-1}])assert.deepEqual(review(room,bad),unreviewed);
});
test('unsupported or lossy affected records and unknown dependencies fail closed',()=>{
 for(const change of [r=>r.shared.schedules[first].recurrenceSeriesId='series',r=>r.shared.schedules[first].extension=true,r=>r.shared.schedules[first].memo=' Keep memo ',r=>r.shared.schedules[first].revision=Number.MAX_SAFE_INTEGER,r=>r.shared.schedules[first].id='other',r=>r.operations.scheduleTombstones={[first]:2},r=>r.shared.knowledge.k={taskId:id},r=>r.shared.tasks[id].knowledgeId='k',r=>r.personal.bob.reminders={[id]:true},r=>r.shared.taskStarts[id]={date:'2026-12-04'},r=>r.internal.link={recordId:id},r=>r.shared.tasks.peer.nextRecurringTaskId=id,r=>r.shared.tasks[id].recurrence='monthly']){const room=fixture();change(room);assert.deepEqual(review(room),conflict);}
});
test('stale task, legacy provenance and used parent or child IDs cannot obtain eligibility',()=>{
 const room=fixture();assert.deepEqual(review(room,{...intent,expectedRevision:0}),conflict);assert.deepEqual(review(room,{...intent,taskKey:'peer',expectedRevision:2}),conflict);
 assert.deepEqual(review(room,{...intent,requestId:'createA'}),conflict);
 const child='taskUnlink_'+hash(['task-delete-unlink-v1','alice',intent.requestId,first]);room.operations.scheduleWrites.alice[child]={kind:'update'};assert.deepEqual(review(room),conflict);
});
test('review bounds affected rows, maps, serialized bytes, depth and malformed JSON',()=>{
 const room=fixture();for(let i=0;i<49;i++)room.shared.schedules['extra'+i]={...room.shared.schedules[first],id:'extra'+i};assert.deepEqual(review(room),unreviewed);
 const many=fixture();for(let i=0;i<500;i++)many.shared.schedules['extra'+i]={title:'Peer'};assert.deepEqual(review(many),unreviewed);
 const large=fixture();large.personal.bob.big='\u65e5'.repeat(700000);assert.deepEqual(review(large),unreviewed);
 const deep=fixture();let obj=deep;for(let i=0;i<65;i++){obj.deep={};obj=obj.deep;}assert.deepEqual(review(deep),unreviewed);
 const malformed=fixture();malformed.personal.bob.sparse=Array(2);assert.deepEqual(review(malformed),unreviewed);
 const nodes=fixture();nodes.personal.bob.list=Array(100001).fill(false);assert.deepEqual(review(nodes),unreviewed);
});
test('standalone eligible tasks remain reviewable and exact prior deletion is not a fresh review',()=>{
 const room=commit(lifecycle.planStagedTaskLifecycle(empty(),command,actor)),result=approved(room);assert.deepEqual(result.schedules,[]);const deleted=commit(lifecycle.planStagedTaskLifecycle(room,intent,actor));assert.deepEqual(review(deleted),conflict);
});
test('composite creation provenance survives discarded unlink and delete review',()=>{
 const source=commit(schedule(empty(),{kind:'create',requestId:'sourceA',title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'',memo:''},actor));
 const sid='formalSchedule_'+hash(['alice','sourceA']);const values={title:'Composite',description:'',assignee:'Alice',category:'Meeting',status:'\u672a\u7740\u624b',priority:'\u4e2d',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'};
 const made=lifecycle.planStagedTaskLifecycle(source,{kind:'create-from-schedule',requestId:'compositeA',scheduleId:sid,expectedScheduleRevision:1,values},actor);assert.equal(made.action,'commit',made.reason);
 const result=approved(made.room,{...intent,taskKey:made.taskKey});assert.deepEqual(result.schedules,[{id:sid,title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',revision:2}]);assert.equal(result.task.id,made.taskKey);
});

const confirmed=(room,request=intent,who=scope)=>({...request,scheduleUnlinkApproval:approved(room,request,who).confirmation});
function applyDeletion(room,request,who=actor){const before=structuredClone(room),captured=structuredClone(request),result=lifecycle.planStagedTaskLifecycle(room,request,who);assert.deepEqual(room,before);assert.deepEqual(request,captured);return result;}
const rejects=(room,request,who=actor)=>assert.equal(applyDeletion(room,request,who).action,'deny');
const childKey=(request,scheduleId)=>'taskUnlink_'+hash(['task-delete-unlink-v1','alice',request.requestId,scheduleId]);
const replay={action:'replayed',taskKey:id,revision:2};
test('confirmed task deletion unlinks all affected schedules in one immutable candidate',()=>{
 const room=fixture(),request=confirmed(room);assert.equal(lifecycle.validStagedTaskLifecycleIntent(request),true);
 const result=applyDeletion(room,request,{...actor,now:actor.now+100});assert.equal(result.action,'commit',result.reason);assert.equal(result.taskKey,id);assert.equal(result.revision,2);
 const next=result.room;assert.equal(Object.hasOwn(next.shared.tasks,id),false);assert.equal(next.operations.taskLifecycleTombstones[id],2);
 for(const sid of [first,second]){const before=room.shared.schedules[sid],after=next.shared.schedules[sid];assert.equal(after.relatedTaskId,'');assert.equal(after.revision,2);assert.equal(after.updatedBy,'Alice');assert.equal(after.updatedAt,actor.now+100);for(const k of Object.keys(before).filter(k=>!['relatedTaskId','revision','updatedBy','updatedAt','lastChange'].includes(k)))assert.deepEqual(after[k],before[k]);const child=next.operations.scheduleWrites.alice[childKey(request,sid)];assert.equal(child.scheduleId,sid);assert.equal(child.revision,2);assert.equal(child.kind,'update');}
 assert.deepEqual(next.shared.tasks.peer,room.shared.tasks.peer);for(const k of ['knowledge','taskStarts'])assert.deepEqual(next.shared[k],room.shared[k]);for(const k of ['access','internal','personal'])assert.deepEqual(next[k],room[k]);assert.deepEqual(next.operations.other,room.operations.other);
 const marker=next.operations.taskLifecycleWrites.alice[request.requestId];assert.equal(marker.kind,'delete');assert.match(marker.unlinkReceiptDigest,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(marker).includes(first)&&!JSON.stringify(marker).includes(second));assert.deepEqual(applyDeletion(next,request),replay);
});
test('ordinary delete still rejects a link and malformed approval cannot be reviewed or written',()=>{
 const room=fixture();rejects(room,intent);for(const value of [null,undefined,'','0'.repeat(63),'Z'.repeat(64),{},[]]){const request={...intent,scheduleUnlinkApproval:value};assert.equal(lifecycle.validStagedTaskLifecycleIntent(request),false);rejects(room,request);assert.deepEqual(review(room,request),unreviewed);}
 const request=confirmed(room);assert.deepEqual(review(room,request),unreviewed);assert.equal(lifecycle.validStagedTaskLifecycleIntent({...request,uid:'alice'}),false);assert.equal(lifecycle.validStagedTaskLifecycleIntent({...command,scheduleUnlinkApproval:request.scheduleUnlinkApproval}),false);rejects(room,{...request,scheduleUnlinkApproval:'0'.repeat(64)});
});
test('stale selected content or affected membership invalidates the original approval',()=>{
 const room=fixture(),request=confirmed(room);for(const change of [r=>r.shared.tasks[id].description='Changed without revision',r=>r.shared.tasks[id].revision++,r=>r.shared.schedules[first].title='Changed without revision',r=>r.shared.schedules[first].revision++,r=>delete r.shared.schedules[second],r=>r.shared.schedules[second].relatedTaskId='']){const r=structuredClone(room);change(r);rejects(r,request);}
 rejects(linked(room,'scheduleC','Evening','2026-12-04T09:00:00.000Z','2026-12-04T10:00:00.000Z'),request);rejects(room,{...request,requestId:'another'});rejects(room,{...request,expectedRevision:0});
});
test('fresh approval binds verified room, actor, current role and display name',()=>{
 const room=fixture(),request=confirmed(room);for(const who of [{...actor,roomId:'room-b'},{...actor,roomId:undefined},{...actor,uid:'admin'},{...actor,uid:'bob'},{...actor,uid:'unknown'}])rejects(room,request,who);
 for(const change of [r=>r.access.members.alice='admin',r=>r.internal.identities.alice.displayName='New Alice',r=>r.internal.identities.alice.approved=false,r=>r.internal.identities.alice.suspendedAt=0]){const r=structuredClone(room);change(r);rejects(r,request);}
});
test('remaining references or child conflicts never permit partial deletion',()=>{
 const room=fixture(),request=confirmed(room);for(const change of [r=>r.shared.knowledge.k={taskId:id},r=>r.personal.bob.reminders={[id]:true},r=>r.shared.taskStarts[id]={date:'2026-12-04'},r=>r.internal.link={recordId:id},r=>r.operations.scheduleWrites.alice[childKey(request,second)]={kind:'update'},r=>r.operations.scheduleTombstones={[second]:2},r=>r.shared.schedules[second].recurrenceSeriesId='series',r=>r.shared.schedules[second].extension=true]){const r=structuredClone(room);change(r);rejects(r,request);}
});
test('unrelated changes remain intact and do not invalidate a fresh approval',()=>{
 const room=fixture(),request=confirmed(room);room.shared.tasks.peer.title='New peer title';room.personal.bob.todos.p.text='New private text';room.operations.other.keep=false;
 const next=commit(applyDeletion(room,request));assert.deepEqual(next.shared.tasks.peer,room.shared.tasks.peer);assert.deepEqual(next.personal,room.personal);assert.deepEqual(next.operations.other,room.operations.other);
});
test('historical replay does not undo a later schedule edit or deletion',()=>{
 const room=fixture(),request=confirmed(room),done=commit(applyDeletion(room,request));const row=done.shared.schedules[first];
 const edited=commit(schedule(done,{kind:'update',requestId:'laterScheduleEdit',scheduleId:first,expectedRevision:2,title:'Later title',startAt:row.startAt,endAt:row.endAt,location:row.location,memo:row.memo},actor));
 const removed=commit(schedule(edited,{kind:'delete',requestId:'laterScheduleDelete',scheduleId:second,expectedRevision:2},actor));assert.deepEqual(applyDeletion(removed,request),replay);assert.equal(removed.shared.schedules[first].title,'Later title');assert.equal(Object.hasOwn(removed.shared.schedules,second),false);
 rejects(removed,intent);rejects(removed,{...request,scheduleUnlinkApproval:'0'.repeat(64)});rejects(removed,{...request,requestId:'another'});rejects(removed,request,{...actor,roomId:'room-b'});
});
test('historical replay rejects corrupt parent or missing and inconsistent child evidence',()=>{
 const room=fixture(),request=confirmed(room),done=commit(applyDeletion(room,request)),key=childKey(request,first);
 for(const change of [r=>delete r.operations.taskLifecycleTombstones[id],r=>r.operations.taskLifecycleWrites.alice[request.requestId].unlinkReceiptDigest='0'.repeat(64),r=>delete r.operations.scheduleWrites.alice[key],r=>r.operations.scheduleWrites.alice[key].digest='0'.repeat(64),r=>r.operations.scheduleWrites.alice[key].revision=3,r=>r.operations.scheduleWrites.alice[key].committedAt++,r=>delete r.shared.schedules[first],r=>r.shared.schedules[first].revision=1,r=>r.internal.identities.alice.approved=false]){const r=structuredClone(done);change(r);rejects(r,request);}
});
test('a pre-existing derived child receipt is not accepted as part of a fresh deletion',()=>{
 const room=fixture(),row=room.shared.schedules[first],requestId=childKey(intent,first);
 const partial=commit(schedule(room,{kind:'update',requestId,scheduleId:first,expectedRevision:1,title:row.title,startAt:row.startAt,endAt:row.endAt,location:row.location,memo:row.memo,relation:{taskId:'',expectedTaskRevision:null}},actor));
 assert.deepEqual(review(partial),conflict);
});
test('standalone confirmed deletion and original standalone receipt remain distinct',()=>{
 const room=commit(lifecycle.planStagedTaskLifecycle(empty(),command,actor)),request=confirmed(room),old=commit(applyDeletion(room,intent)),next=commit(applyDeletion(room,request));
 assert.equal(old.operations.taskLifecycleWrites.alice[intent.requestId].digest,hash(['task-lifecycle-v1','delete',id,2]));assert.deepEqual(applyDeletion(old,intent),replay);assert.deepEqual(applyDeletion(next,request),replay);rejects(old,request);rejects(next,intent);
});

test('historical unlink must be visible at its exact committed schedule revision',()=>{
 const room=fixture(),request=confirmed(room),done=commit(applyDeletion(room,request));
 const corrupt=structuredClone(done);corrupt.shared.schedules[first].relatedTaskId=id;rejects(corrupt,request);
 const row=done.shared.schedules[first],laterTask=commit(lifecycle.planStagedTaskLifecycle(done,{...command,requestId:'laterTask'},actor));
 const newId='formalTask_'+hash(['alice','laterTask']);
 const relinked=commit(schedule(laterTask,{kind:'update',requestId:'laterRelink',scheduleId:first,expectedRevision:2,title:row.title,startAt:row.startAt,endAt:row.endAt,location:row.location,memo:row.memo,relation:{taskId:newId,expectedTaskRevision:1}},actor));
 assert.deepEqual(applyDeletion(relinked,request),replay);assert.equal(relinked.shared.schedules[first].relatedTaskId,newId);
});
