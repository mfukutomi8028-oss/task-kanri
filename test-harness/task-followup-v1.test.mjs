import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validDetailedTaskCreationV1,normalizedTaskCreationValuesV1,taskCreationFieldsV1} from '../security/task-creation-fields-v1.mjs';
import {planRoomTaskLinkV1} from '../security/staged-task-link-v1.mjs';
import * as wire from '../security/task-followup-wire-v1.mjs';
import * as composite from '../security/staged-task-followup-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const actor={uid:'alice',roomId:'room',now:1800000000000};
const values={title:'Follow-up',description:'Next action',assignee:'Alice',category:'IT',status:'未着手',priority:'高',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'};
const command=(extra={})=>({kind:'create-followup',requestId:'follow-1',sourceTaskKey:'a',expectedSourceRevision:2,values:structuredClone(values),...extra});
const room=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice'],categories:['IT']},workflowV148Rest:{savedViews:{keep:{x:1}}},workflowV152Rest:{duplicates:{}}},shared:{tasks:{a:{id:'a',title:'Original',revision:2,status:'完了'},b:{id:'b',title:'Other',revision:3,status:'未着手'}}},personal:{bob:{todos:{private:{text:'private'}}}}});
const id='formalTask_'+hash(['alice','follow-1']);
// Only the detailed creation dependency is doubled: mirror the actual fixed
// ID, canonical receipt digest, revision and historical replay contract. The
// composite and the existing link planner/room scanner execute for real.
function createDetailed(r,c,t){
  if(!validDetailedTaskCreationV1(c))return {action:'deny',reason:'invalid-intent'};
  const id='formalTask_'+hash([t.uid,c.requestId]),v=normalizedTaskCreationValuesV1(c.values);
  const digest=hash(['task-detailed-create-v1',id,1,...taskCreationFieldsV1.map(k=>v[k])]);
  const ops=r.operations??{},all=ops.taskLifecycleWrites??{},own=all[t.uid]??{},prior=own[c.requestId];
  if(prior)return prior.digest===digest&&prior.taskKey===id&&prior.authorUid===t.uid&&((r.shared.tasks[id]?.revision??0)>=1||ops.taskLifecycleTombstones?.[id]>1)?{action:'replayed',taskKey:id,revision:1}:{action:'deny',reason:'request-id-reused'};
  if(r.shared.tasks[id]||ops.taskLifecycleTombstones?.[id]||v.category!=='IT')return {action:'deny',reason:'record-conflict'};
  return {action:'commit',taskKey:id,revision:1,room:{...r,shared:{...r.shared,tasks:{...r.shared.tasks,[id]:{...v,id,revision:1}}},operations:{...ops,taskLifecycleWrites:{...all,[t.uid]:{...own,[c.requestId]:{kind:'create',taskKey:id,revision:1,digest,authorUid:t.uid,committedAt:t.now}}}}}};
}
const plan=(r=room(),c=command(),t=actor,create=createDetailed)=>composite.planRoomTaskFollowupV1(r,c,t,create);
test('strict command accepts full ordinary task fields and denies forged or recurring commands',()=>{
  assert.equal(wire.validTaskFollowupIntentV1(command()),true);
  for(const c of [command({uid:'bob'}),command({sourceTaskKey:'__proto__'}),command({expectedSourceRevision:-1}),command({values:{...values,recurrence:'daily'}}),command({values:{...values,status:'完了'}}),command({repeat:{}})])assert.equal(wire.validTaskFollowupIntentV1(c),false);
});
test('draft uses old follow-up wording, classification and priority without copying unrelated content',()=>{
  const draft=wire.taskFollowupDraftV1({id:'a',revision:2,title:'元タスク',description:'secret',details:{category:'IT',priority:'高',assignee:'Other'},collections:{tags:['copy']}},'Alice');
  assert.deepEqual(draft,{...values,title:'フォロー：元タスク',description:'元タスク「元タスク」の後続確認・対応です。\n\n',category:'IT'});
  const long=wire.taskFollowupDraftV1({id:'a',revision:2,title:'a'.repeat(64)+'😀'},'Alice');
  assert.equal(wire.validTaskFollowupIntentV1(command({values:long})),true);
});
test('creates one task and both related edges in the same candidate without changing source or private data',()=>{
  const r=room(),before=structuredClone(r),out=plan(r);assert.equal(out.action,'commit');assert.equal(out.taskKey,id);assert.equal(out.sourceTaskKey,'a');assert.equal(out.revision,1);
  assert.equal(out.room.shared.tasks[id].title,'Follow-up');assert.deepEqual(out.room.shared.tasks.a,before.shared.tasks.a);
  assert.deepEqual(out.room.internal.workflowV148Rest,{savedViews:{keep:{x:1}},relations:{[id]:{a:true},a:{[id]:true}}});
  assert.deepEqual(out.room.personal,before.personal);assert.deepEqual(r,before);
  assert.deepEqual(Object.keys(out.room.operations.taskFollowupWrites.alice['follow-1']).sort(),['committedAt','digest']);
});
test('missing or stale source, viewer, suspension, or a duplicate source do not produce a candidate',()=>{
  const missing=room();delete missing.shared.tasks.a;assert.equal(plan(missing).action,'deny');assert.equal(plan(room(),command({expectedSourceRevision:1})).action,'deny');
  assert.equal(plan(room(),command(),{...actor,uid:'bob'}).reason,'not-authorized');const suspended=room();suspended.internal.identities.alice.suspendedAt=actor.now;assert.equal(plan(suspended).reason,'not-authorized');
  const dup=room();dup.internal.workflowV152Rest.duplicates.a={targetId:'b'};assert.equal(plan(dup).action,'deny');assert.equal(dup.operations,undefined);
});
test('creation or relationship failure leaves the input intact and cannot adopt an existing ordinary creation',()=>{
  const r=room(),before=structuredClone(r);
  assert.equal(plan(r,command({values:{...values,category:'Unknown'}})).action,'deny');
  r.internal.workflowV148Rest.relations={a:{[id]:true}};const dangling=structuredClone(r);assert.equal(plan(r).action,'deny');assert.deepEqual(r,dangling);
  const ordinary=createDetailed(before,{kind:'create',requestId:'follow-1',values},actor).room;assert.equal(plan(ordinary).action,'deny');assert.equal(ordinary.operations.taskFollowupWrites,undefined);
});
test('same operation replays without restoring a link removed later or recreating deleted tasks',()=>{
  const first=plan();assert.equal(first.action,'commit');const r=first.room;
  const removed=planRoomTaskLinkV1(r,{kind:'related',requestId:'unlink',taskKey:id,peerKey:'a',expectedRevision:1,expected:{forward:true,reverse:true},linked:false},{...actor,now:actor.now+1});assert.equal(removed.action,'commit');
  const later=removed.room;delete later.shared.tasks[id];later.operations.taskLifecycleTombstones={[id]:2};delete later.shared.tasks.a;
  assert.deepEqual(plan(later),{action:'replayed',taskKey:id,sourceTaskKey:'a',revision:1});assert.equal(later.shared.tasks[id],undefined);assert.equal(later.internal.workflowV148Rest.relations,undefined);
});
test('changed source or content, missing child proof and revoked membership reject replay',()=>{
  const first=plan();assert.equal(first.action,'commit');const r=first.room;
  assert.equal(plan(r,command({sourceTaskKey:'b',expectedSourceRevision:3})).reason,'request-id-reused');
  assert.equal(plan(r,command({values:{...values,title:'Different'}})).reason,'request-id-reused');
  const partial=structuredClone(r);delete partial.operations.taskLinkWrites.alice;assert.equal(plan(partial).action,'deny');
  const revoked=structuredClone(r);revoked.access.members.alice='viewer';assert.equal(plan(revoked).reason,'not-authorized');
});
test('ACK binds deterministic created key, original task and exact revision without accepting extra fields',()=>{
  const ack={status:'applied',taskKey:id,revision:1,sourceTaskKey:'a'};
  assert.deepEqual(wire.taskFollowupAckV1(command(),ack,id),ack);
  for(const v of [{...ack,taskKey:'wrong'},{...ack,sourceTaskKey:'b'},{...ack,revision:2},{...ack,extra:true}])assert.equal(wire.taskFollowupAckV1(command(),v,id),null);
});
