import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../security/staged-schedule-write.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const plan=(room,intent,uid='alice',now=2000)=>{
  assert.equal(typeof mod.planStagedScheduleWrite,'function','schedule planner missing');
  return mod.planStagedScheduleWrite(room,intent,{uid,now});
};
const old={id:'old',title:'Old meeting',startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-04T01:00:00.000Z',assignee:'Alice',category:'Meeting',location:'Room A',memo:'Old memo',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:4,createdAt:100,createdBy:'Bob',updatedAt:1000,updatedBy:'Bob',extension:{keep:true}};
const room=()=>({access:{members:{alice:'editor',bob:'admin',viewer:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},viewer:{approved:true,displayName:'Viewer'}}},shared:{schedules:{old:structuredClone(old)},tasks:{t:{title:'Keep'}},businessMemos:{m:{title:'Keep'}}},personal:{alice:{todos:{p:{text:'Keep'}}}},operations:{other:{keep:true}}});
const values={title:' New meeting ',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:' Room B ',memo:' Agenda '};
const create={kind:'create',requestId:'create1',...values};
const update={kind:'update',requestId:'edit1',scheduleId:'old',expectedRevision:4,...values};
const newId='formalSchedule_c64e6389c53df4344f2f0f58dc6c65f7437696555417834390013559c9fc95a0';
const denied=(r,i,reason,uid)=>{const before=structuredClone(r);assert.deepEqual(plan(r,i,uid),{action:'deny',reason});assert.deepEqual(r,before);};
test('create uses verified actor, canonical UTC times, deterministic ID and atomic receipt',()=>{
 const r=room(),before=structuredClone(r),res=plan(r,create);assert.equal(res.action,'commit');assert.equal(res.scheduleId,newId);assert.equal(res.revision,1);
 const row=res.room.shared.schedules[newId];assert.deepEqual({...row,lastChange:undefined},{id:newId,title:'New meeting',startAt:values.startAt,endAt:values.endAt,assignee:'Alice',category:'\u305d\u306e\u4ed6',location:'Room B',memo:'Agenda',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:1,createdAt:2000,createdBy:'Alice',updatedAt:2000,updatedBy:'Alice',lastChange:undefined});
 assert.equal(row.lastChange.label,'\u65b0\u898f\u4e88\u5b9a');assert.deepEqual(res.room.shared.schedules.old,old);assert.deepEqual(res.room.shared.tasks,r.shared.tasks);assert.deepEqual(res.room.personal,r.personal);assert.deepEqual(res.room.operations.other,r.operations.other);assert.deepEqual(r,before);
 assert.equal(res.room.operations.scheduleWrites.alice.create1.scheduleId,newId);
});
test('update preserves unknown metadata, assignee, category, creator and unrelated records',()=>{
 const r=room(),res=plan(r,update,'bob');assert.equal(res.action,'commit');assert.equal(res.revision,5);const row=res.room.shared.schedules.old;
 assert.deepEqual({...row,lastChange:undefined},{...old,title:'New meeting',startAt:values.startAt,endAt:values.endAt,location:'Room B',memo:'Agenda',revision:5,updatedAt:2000,updatedBy:'Bob',lastChange:undefined});assert.equal(row.lastChange.label,'\u65e5\u6642\u5909\u66f4');assert.deepEqual(r.shared.schedules.old,old);assert.deepEqual(res.room.personal,r.personal);
});
test('viewer, revoked, suspended and unknown users cannot create, edit or replay',()=>{
 const r=room();for(const uid of ['viewer','missing'])for(const intent of [create,update])denied(r,intent,'not-authorized',uid);
 const result=plan(r,create);result.room.internal.identities.alice.suspendedAt=123;denied(result.room,create,'not-authorized');delete result.room.internal.identities.alice.suspendedAt;result.room.internal.identities.alice.approved=false;denied(result.room,create,'not-authorized');
});
test('reject malformed dates, reversed ranges, oversized or caller-owned fields',()=>{
 const r=room();for(const i of [{...create,startAt:'2026-02-30T00:00:00.000Z'},{...create,startAt:'2026-12-04T10:00'},{...create,endAt:create.startAt},{...create,title:' '},{...create,title:'a'.repeat(81)},{...create,location:'a'.repeat(61)},{...create,memo:'a'.repeat(1001)},{...create,assignee:'Bob'},{...create,uid:'bob'},{...create,requestId:'__proto__'},{...update,expectedRevision:-1}])denied(r,i,'invalid-intent');
});
test('same-assignee overlap is denied, adjacent schedules and different assignees are allowed',()=>{
 const r=room(),overlap={...create,startAt:'2026-12-04T00:30:00.000Z'};denied(r,overlap,'overlap-unreviewed');assert.equal(plan(r,create).action,'commit');assert.equal(plan(r,overlap,'bob').action,'commit');
 const peer={...old,id:'peer',startAt:'2026-12-04T01:30:00.000Z',endAt:'2026-12-04T03:00:00.000Z'};r.shared.schedules.peer=peer;denied(r,update,'overlap-unreviewed');
});
test('an existing overlapping interval permits text-only edits without introducing a new overlap',()=>{
 const r=room();r.shared.schedules.peer={...old,id:'peer'};assert.equal(plan(r,{...update,startAt:old.startAt,endAt:old.endAt}).action,'commit');
});
test('stale revision, linked or copied schedule, unknown shape and unchanged edit are denied',()=>{
 const r=room();denied(r,{...update,expectedRevision:3},'stale-or-missing-schedule');for(const patch of [{relatedTaskId:'t'},{recurrenceSeriesId:'series'},{recurrenceDate:'2026-12-04'},{assignee:undefined},{startAt:'2026-12-04T09:00'}]){const next=room();Object.assign(next.shared.schedules.old,patch);denied(next,update,'unreviewed-schedule');}
 denied(r,{...update,title:old.title,location:old.location,memo:old.memo,startAt:old.startAt,endAt:old.endAt},'no-change');
});
test('exact receipt replay is historical and a reused operation ID or inconsistent receipt is rejected',()=>{
 const first=plan(room(),create);assert.deepEqual(plan(first.room,create),{action:'replayed',scheduleId:newId,revision:1});denied(first.room,{...create,title:'Different'},'request-id-reused');
 const edited=plan(first.room,{...update,scheduleId:newId,expectedRevision:1,title:'Changed'});assert.equal(edited.action,'commit');assert.deepEqual(plan(edited.room,create),{action:'replayed',scheduleId:newId,revision:1});
 const broken=structuredClone(first.room);delete broken.shared.schedules[newId];denied(broken,create,'request-id-reused');
});
test('only unlinked newly staged schedules may be deleted; tombstone prevents resurrection',()=>{
 const r=room();denied(r,{kind:'delete',requestId:'deleteOld',scheduleId:'old',expectedRevision:4},'unreviewed-schedule');const first=plan(r,create);const del={kind:'delete',requestId:'delete1',scheduleId:newId,expectedRevision:1};
 const linked=structuredClone(first.room);linked.shared.tasks.t.scheduleId=newId;denied(linked,del,'dependent-schedule');const extended=structuredClone(first.room);extended.shared.schedules[newId].unknown=true;denied(extended,del,'unreviewed-schedule');
 const removed=plan(first.room,del,'bob');assert.equal(removed.action,'commit');assert.equal(removed.room.shared.schedules[newId],undefined);assert.equal(removed.room.operations.scheduleTombstones[newId],2);assert.deepEqual(plan(removed.room,del,'bob'),{action:'replayed',scheduleId:newId,revision:2});assert.deepEqual(plan(removed.room,create),{action:'replayed',scheduleId:newId,revision:1});denied(removed.room,{...update,scheduleId:newId,expectedRevision:1},'deleted-id');
});
test('unreviewed collection or malformed relevant interval cannot silently allow a time change',()=>{
 const r=room();r.operations.scheduleWrites=[];denied(r,create,'room-unavailable');const q=room();q.shared.schedules.peer={id:'peer',assignee:'Alice',startAt:'bad',endAt:'bad'};denied(q,create,'unreviewed-overlap');
});

const deleteIntent={kind:'delete',requestId:'deleteReview1',scheduleId:newId,expectedRevision:1};
const editorScope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const adminScope={uid:'bob',roomId:'room-a',role:'admin',displayName:'Bob',canWriteShared:true};
const preview=(r,intent=deleteIntent,scope=editorScope)=>{
 assert.equal(typeof mod.reviewStagedScheduleDeletion,'function','deletion review missing');
 const before=structuredClone(r),result=mod.reviewStagedScheduleDeletion(r,intent,scope);
 assert.deepEqual(r,before,'read-only review mutated room');return result;
};
test('deletion review is read-only and returns only eligibility for editor and admin',()=>{
 const r=plan(room(),create).room;
 for(const scope of [editorScope,adminScope])assert.deepEqual(preview(r,deleteIntent,scope),{status:'eligible'});
 assert.equal(r.shared.schedules[newId].revision,1);assert.equal(r.operations.scheduleTombstones,undefined);assert.equal(r.operations.scheduleWrites.alice.deleteReview1,undefined);
});
test('deletion review rejects stale identity or authority',()=>{
 const r=plan(room(),create).room;
 for(const scope of [{...editorScope,role:'admin'},{...editorScope,displayName:'Renamed'},{...editorScope,canWriteShared:false},{...editorScope,uid:'viewer',role:'viewer',displayName:'Viewer'},{...editorScope,uid:'missing'}])assert.deepEqual(preview(r,deleteIntent,scope),{status:'forbidden'});
 r.internal.identities.alice.suspendedAt=123;assert.deepEqual(preview(r),{status:'forbidden'});
});
test('deletion review rejects invalid commands without accepting caller-owned fields',()=>{
 const r=plan(room(),create).room;
 for(const intent of [null,create,{...deleteIntent,expectedRevision:-1},{...deleteIntent,uid:'bob'},{...deleteIntent,overlapApproval:'0'.repeat(64)}])assert.deepEqual(preview(r,intent),{status:'unreviewed'});
});
test('deletion review denies old, stale, recurring, extended or unproven records',()=>{
 const r=plan(room(),create).room;
 assert.deepEqual(preview(r,{...deleteIntent,scheduleId:'old',expectedRevision:4}),{status:'conflict'});
 assert.deepEqual(preview(r,{...deleteIntent,expectedRevision:0}),{status:'conflict'});
 for(const patch of [{relatedTaskId:'t'},{recurrenceSeriesId:'series'},{recurrenceDate:'2026-12-04'},{extension:true}]){
  const next=structuredClone(r);Object.assign(next.shared.schedules[newId],patch);assert.deepEqual(preview(next),{status:'conflict'});
 }
 for(const receipt of [null,{...r.operations.scheduleWrites.alice.create1,authorUid:'bob'}]){
  const next=structuredClone(r);if(receipt)next.operations.scheduleWrites.alice.create1=receipt;else delete next.operations.scheduleWrites.alice.create1;
  assert.deepEqual(preview(next),{status:'conflict'});
 }
});
test('deletion review hides dependency details including other users private references',()=>{
 const r=plan(room(),create).room;
 for(const attach of [next=>{next.shared.tasks.t.scheduleId=newId;},next=>{next.personal.bob={reminders:{[newId]:{note:'private synthetic data'}}};},next=>{next.personal.bob={inbox:{item:{scheduleId:newId}}};}]){
  const next=structuredClone(r);attach(next);assert.deepEqual(preview(next),{status:'conflict'});
  denied(next,deleteIntent,'dependent-schedule');
 }
});
test('deletion review is not a reservation and rejects a reused or completed operation',()=>{
 const r=plan(room(),create).room;
 assert.deepEqual(preview(r,{...deleteIntent,requestId:create.requestId}),{status:'conflict'});
 assert.deepEqual(preview(r),{status:'eligible'});
 const linked=structuredClone(r);linked.shared.tasks.t.scheduleId=newId;denied(linked,deleteIntent,'dependent-schedule');
 const removed=plan(r,deleteIntent);assert.equal(removed.action,'commit');assert.deepEqual(preview(removed.room),{status:'conflict'});
 assert.deepEqual(plan(removed.room,deleteIntent),{action:'replayed',scheduleId:newId,revision:2});
});
