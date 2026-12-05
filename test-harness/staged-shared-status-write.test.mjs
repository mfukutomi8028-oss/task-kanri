import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewStagedSharedStatusRetirement} from '../security/staged-shared-status-review.mjs';
import {planPersonalStatusSettingsWrite} from '../security/staged-status-settings-write.mjs';
import {validPersonalStatusSettingsIntent} from '../security/staged-status-settings-contract.mjs';
const api=await import('../security/staged-shared-status-write.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('staged-shared-status-write.mjs'))return {};throw e;});
const rowApi=await import('../security/staged-task-status-change.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('staged-task-status-change.mjs'))return {};throw e;});
const done='\u5b8c\u4e86',open='\u672a\u7740\u624b',old='Waiting A',target='Review A',base=[open,old,'Other A',done];
const actor={uid:'alice',roomId:'room-a',now:1796428800000};
const row=(status=old,revision=1)=>({title:'Synthetic',description:'Keep body',status,revision,recurrence:'none',completedAt:0,completedMemo:'',history:[{text:'Prior history'}],comments:[{text:'Keep comment'}],extra:{keep:true},updatedAt:actor.now-1});
const initial=()=>({access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}},meta:{statuses:[old,done]}},shared:{tasks:{a:row(),z:row(old,3),other:row(open)},schedules:{s:{relatedTaskId:'a'}},knowledge:{k:{taskId:'other',title:'Keep'}},taskStarts:{a:{date:'2026-12-03'}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[...base]},todos:{t:{text:'Keep'}}},bob:{statusSettings:{ownerUid:'bob',statuses:[old,done]}},admin:{statusSettings:{ownerUid:'admin',statuses:[...base]}}},operations:{unrelated:{keep:true}}});
const rename=(patch={})=>({kind:'rename-shared',requestId:'renameA',baseline:[...base],status:old,nextStatus:target,...patch});
const remove=(patch={})=>({kind:'delete-shared',requestId:'removeA',baseline:[...base],status:old,replacementStatus:'Other A',...patch});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const childId=(intent,key,uid='alice',roomId='room-a')=>'statusRetire_'+hash(['shared-status-child-v1',roomId,uid,intent.requestId,key]);
function approved(room,intent=rename(),context=actor){const r=reviewStagedSharedStatusRetirement(room,intent,context);assert.equal(r.status,'ready',JSON.stringify(r));return {...intent,confirmation:r.confirmation};}
function plan(room,intent,context=actor){assert.equal(typeof api.planStagedSharedStatusRetirement,'function','missing shared status write planner');const before=structuredClone(room),command=structuredClone(intent);const result=api.planStagedSharedStatusRetirement(room,intent,context);assert.deepEqual(room,before);assert.deepEqual(intent,command);return result;}
function commit(room,intent,context=actor){const r=plan(room,intent,context);assert.equal(r.action,'commit',JSON.stringify(r));return r.room;}
function denied(room,intent,context=actor){const r=plan(room,intent,context);assert.equal(r.action,'deny',JSON.stringify(r));assert.equal(Object.hasOwn(r,'room'),false);return r.reason;}
function replayed(room,intent,context=actor){assert.deepEqual(plan(room,intent,context),{action:'replayed',count:2});}

test('rename builds one candidate for all tasks and own list, with ordinary status history and receipts',()=>{
 const room=initial(),command=approved(room),next=commit(room,command);
 assert.deepEqual(next.personal.alice.statusSettings,{ownerUid:'alice',statuses:[open,target,'Other A',done]});
 assert.deepEqual(next.personal.alice.todos,room.personal.alice.todos);assert.deepEqual(next.personal.bob,room.personal.bob);assert.deepEqual(next.personal.admin,room.personal.admin);
 for(const key of ['a','z']){const before=room.shared.tasks[key],after=next.shared.tasks[key],id=childId(command,key);
  assert.equal(after.status,target);assert.equal(after.revision,before.revision+1);assert.equal(after.completedAt,0);assert.equal(after.completedMemo,'');assert.equal(after.updatedBy,'Alice');assert.equal(after.updatedAt,actor.now);
  assert.deepEqual(after.history.slice(0,-1),before.history);assert.equal(after.history.length,before.history.length+1);
  assert.deepEqual(after.history.at(-1),{id:'taskAction_'+hash(['alice',id]),author:'Alice',text:'\u72b6\u614b\u3092\u300cWaiting A\u300d\u304b\u3089\u300cReview A\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002',createdAt:actor.now});
  assert.deepEqual(after.comments,before.comments);assert.deepEqual(after.extra,before.extra);assert.equal(after.description,before.description);assert.equal(after.lastChange.summary,old+' \u2192 '+target);
  assert.deepEqual(next.operations.taskLifecycleWrites.alice[id],{kind:'status',taskKey:key,revision:before.revision+1,digest:hash(['task-lifecycle-v1','status',key,before.revision+1,target,'']),authorUid:'alice',committedAt:actor.now});
 }
 assert.deepEqual(next.shared.tasks.other,room.shared.tasks.other);for(const k of ['schedules','knowledge','taskStarts'])assert.deepEqual(next.shared[k],room.shared[k]);
 for(const k of ['access','internal'])assert.deepEqual(next[k],room[k]);assert.deepEqual(next.operations.unrelated,room.operations.unrelated);
 const marker=next.operations.personalStatusSettingsWrites.alice.renameA;assert.equal(marker.kind,'rename-shared');assert.equal(marker.authorUid,'alice');assert.equal(marker.count,2);assert.match(marker.digest,/^[0-9a-f]{64}$/);assert.match(marker.effectsDigest,/^[0-9a-f]{64}$/);assert.equal(Object.hasOwn(marker,'affected'),false);
 replayed(next,command);
});
test('used delete requires explicit open replacement and preserves peer settings and completion fields',()=>{
 const room=initial(),command=approved(room,remove()),next=commit(room,command);
 assert.deepEqual(next.personal.alice.statusSettings.statuses,[open,'Other A',done]);assert.deepEqual(next.personal.bob,room.personal.bob);
 for(const key of ['a','z']){assert.equal(next.shared.tasks[key].status,'Other A');assert.equal(next.shared.tasks[key].completedAt,0);assert.equal(next.shared.tasks[key].completedMemo,'');}
 replayed(next,command);assert.equal(validPersonalStatusSettingsIntent(command),false);
});
test('stale full-room confirmation never yields even a partial candidate',()=>{
 const room=initial(),command=approved(room);
 for(const change of [r=>{r.shared.tasks.z.revision++;},r=>{r.shared.tasks.z.title='Updated';},r=>{r.shared.tasks.new=row();},r=>{r.shared.tasks.other.nextRecurringTaskId='z';},r=>{r.personal.alice.statusSettings.statuses.reverse();},r=>{r.shared.schedules.s.title='Updated';},r=>{r.personal.bob.statusSettings.statuses.push('New peer');}]){const copy=structuredClone(room);change(copy);denied(copy,command);}
});
test('forged confirmation, scope, task IDs or completed fallback cannot commit',()=>{
 const room=initial(),command=approved(room);assert.equal(denied(room,{...command,confirmation:'0'.repeat(64)}),'stale-status-review');
 for(const invalid of [{...command,confirmation:undefined},{...command,uid:'bob'},{...command,tasks:['a']},{...command,force:true},{...command,nextStatus:done},{...command,kind:'rename'}])assert.equal(denied(room,invalid),'invalid-intent');
 denied(room,command,{...actor,roomId:'room-b'});denied(room,command,{...actor,uid:'admin'});assert.equal(denied(room,command,{...actor,now:0}),'invalid-intent');
 assert.equal(validPersonalStatusSettingsIntent(command),false);assert.deepEqual(planPersonalStatusSettingsWrite(room,command,actor),{action:'deny',reason:'invalid-intent'});
});
test('current shared authorization applies on first commit and historical replay',()=>{
 const room=initial(),command=approved(room),next=commit(room,command);
 for(const snapshot of [room,next])for(const change of [r=>{r.access.members.alice='viewer';},r=>{r.internal.identities.alice.approved=false;},r=>{r.internal.identities.alice.suspendedAt=1;},r=>{delete r.access.members.alice;}]){const copy=structuredClone(snapshot);change(copy);assert.equal(denied(copy,command),'not-authorized');}
 const admin={...actor,uid:'admin'},adminCommand=approved(room,rename(),admin),adminNext=commit(room,adminCommand,admin);assert.equal(adminNext.shared.tasks.a.updatedBy,'Admin');assert.deepEqual(adminNext.personal.alice,room.personal.alice);
});
test('a failure on the second child never returns the first child change or private list',()=>{
 const room=initial(),plain=rename(),id=childId(plain,'z');room.operations.taskLifecycleWrites={alice:{[id]:{kind:'status',taskKey:'z',revision:4}}};
 const command=approved(room,plain);assert.equal(denied(room,command),'request-id-reused');
 const other=initial();other.shared.tasks.z.history.push({id:'taskAction_'+hash(['alice',id]),author:'Alice',text:'Existing history',createdAt:actor.now});assert.equal(denied(other,approved(other,plain)),'request-id-reused');
});
test('reused parent ID from private settings cannot overwrite either namespace',()=>{
 const room=initial();const earlier=planPersonalStatusSettingsWrite(room,{kind:'add',requestId:'renameA',baseline:base,status:'Extra A'},actor);assert.equal(earlier.action,'commit');
 const state=earlier.room,command=approved(state,rename({baseline:[...base,'Extra A']}));assert.equal(denied(state,command),'request-id-reused');
 const next=commit(room,approved(room));assert.deepEqual(planPersonalStatusSettingsWrite(next,{kind:'add',requestId:'renameA',baseline:[open,target,'Other A',done],status:'Extra A'},actor),{action:'deny',reason:'request-id-reused'});
});
test('exact replay is historical after later task and settings edits, not an old-list restore',()=>{
 const room=initial(),command=approved(room),next=commit(room,command);
 next.shared.tasks.a.status=open;next.shared.tasks.a.revision++;next.shared.tasks.a.history.push({text:'Later update'});
 next.personal.alice.statusSettings.statuses=[done,target,open,'Other A'];next.shared.tasks.new=row(old,1);
 replayed(next,command,{...actor,now:actor.now+1});assert.equal(denied(next,{...command,nextStatus:'Other target'}),'request-id-reused');
});
test('missing or corrupt child evidence or contradictory exact revision cannot prove replay',()=>{
 const room=initial(),command=approved(room),next=commit(room,command),id=childId(command,'z');
 for(const change of [r=>{delete r.operations.taskLifecycleWrites.alice[id];},r=>{r.operations.taskLifecycleWrites.alice[id].digest='0'.repeat(64);},r=>{r.operations.personalStatusSettingsWrites.alice.renameA.count=1;},r=>{r.shared.tasks.z.revision--;},r=>{r.shared.tasks.z.status=open;},r=>{r.shared.tasks.z.history.pop();},r=>{delete r.shared.tasks.z;}]){const copy=structuredClone(next);change(copy);assert.equal(denied(copy,command),'request-id-reused');}
 const deleted=structuredClone(next);delete deleted.shared.tasks.z;deleted.operations.taskLifecycleTombstones={z:5};replayed(deleted,command);
});
test('capacity admission rejects an oversized atomic candidate without changing the input',()=>{
 const room=initial();room.extension='x'.repeat(1677000);const command=approved(room);assert.equal(denied(room,command),'unreviewed-room');
});
test('ordinary status row builder keeps prior history and exact completion semantics',()=>{
 assert.equal(typeof rowApi.buildStagedTaskStatusRow,'function','missing shared status row builder');
 const before=row(open,2),context={taskKey:'a',expectedRevision:2,status:done,completedMemo:'Done',uid:'alice',author:'Alice',now:actor.now,requestId:'normalA'};
 const after=rowApi.buildStagedTaskStatusRow(before,context);assert.equal(after.status,done);assert.equal(after.completedAt,actor.now);assert.equal(after.completedMemo,'Done');assert.equal(after.revision,3);assert.deepEqual(after.history.slice(0,-1),before.history);assert.equal(after.history.at(-1).id,'taskAction_'+hash(['alice','normalA']));
 const reopened=rowApi.buildStagedTaskStatusRow(after,{...context,expectedRevision:3,status:open,completedMemo:'',requestId:'normalB'});assert.equal(reopened.completedAt,0);assert.equal(reopened.completedMemo,'');assert.equal(reopened.revision,4);assert.deepEqual(reopened.history.slice(0,-1),after.history);
 assert.equal(rowApi.buildStagedTaskStatusRow({...before,history:{old:true}},context),null);
});
