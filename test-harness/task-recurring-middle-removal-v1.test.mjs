import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRecurringMiddleRemovalV1,reviewRecurringMiddleRemovalV1} from '../security/task-recurring-middle-removal-v1.mjs';
const root='formalTask_root',a='rec-formalTask_root-2027-01-25',b='rec-formalTask_root-2027-02-25';
const series={root,ids:[root,a,b]};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const history=(op,at)=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text:'private history',createdAt:at});
const row=(id,revision,parent,next,date,count,history,createdAt)=>({id,revision,recurringParentId:parent,nextRecurringTaskId:next,recurrenceRule:{seriesId:root,occurrenceDate:date,generatedCount:count},history,createdAt,updatedAt:createdAt,operationId:id,title:'private title'});
const receipt=(taskKey,revision,successorId,successorDate,committedAt)=>({kind:'recurring-status',taskKey,revision,successorId,successorDate,committedAt,authorUid:'alice',digest:'a'.repeat(64)});
const fixture=()=>({shared:{tasks:{[root]:row(root,2,'',a,'',1,[history('first',100)],10),[a]:row(a,3,root,b,'2027-01-25',2,[history('first',100),history('second',200)],100),[b]:row(b,1,a,'','2027-02-25',2,[history('second',200)],200),other:{id:'other',title:'Keep'}},schedules:{s:{title:'Keep'}}},operations:{taskLifecycleWrites:{alice:{first:receipt(root,2,a,'2027-01-25',100),second:receipt(a,3,b,'2027-02-25',200)}}},personal:{bob:{keep:true}}});
const topology={root,mode:'keep-existing',removed:[{id:a,revision:4,parentId:root,nextId:b,occurrenceDate:'2027-01-25',generatedCount:2}],survivorIds:[root,b],consumedCount:2,stopAfterId:'',replacement:null,requiresRootProof:false};
const actor={roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor',now:300,requestId:'delete-a'};
const build=(room=fixture(),p=topology,who=actor)=>buildRecurringMiddleRemovalV1(room,series,p,who);
test('middle removal builds an isolated candidate with linked survivors and an immutable proof',()=>{
  const room=fixture(),before=structuredClone(room),result=build(room);assert.ok(result);assert.deepEqual(room,before);
  const {candidate,proof}=result,t=candidate.shared.tasks;
  assert.equal(Object.hasOwn(t,a),false);assert.equal(t[root].nextRecurringTaskId,b);assert.equal(t[b].recurringParentId,root);
  assert.equal(t[root].revision,3);assert.equal(t[b].revision,2);assert.equal(t[root].recurrenceRule.generatedCount,1);assert.equal(t[b].recurrenceRule.generatedCount,2);
  assert.deepEqual(t[root].history.slice(0,-1),before.shared.tasks[root].history);assert.deepEqual(t[b].history.slice(0,-1),before.shared.tasks[b].history);
  assert.equal(candidate.operations.taskLifecycleTombstones[a],4);assert.deepEqual(candidate.operations.taskLifecycleWrites,before.operations.taskLifecycleWrites);
  assert.deepEqual(t.other,before.shared.tasks.other);assert.deepEqual(candidate.personal,before.personal);assert.deepEqual(candidate.shared.schedules,before.shared.schedules);
  assert.equal(proof.removed.id,a);assert.equal(proof.consumedCount,2);assert.equal(proof.edges.length,2);assert.ok(!JSON.stringify(proof).includes('private'));
  assert.deepEqual(candidate.operations.recurringMiddleRemovalsV1[actor.uid][actor.requestId],proof);
  assert.equal(reviewRecurringMiddleRemovalV1(candidate,actor.roomId,actor.uid,actor.requestId),true);
});
test('proof rejects changed receipt, tombstone, survivor links, counts, audit or room scope',()=>{
  const {candidate}=build();
  for(const change of [r=>r.operations.taskLifecycleWrites.alice.first.digest='b'.repeat(64),r=>delete r.operations.taskLifecycleTombstones[a],r=>r.shared.tasks[root].nextRecurringTaskId=a,r=>r.shared.tasks[b].recurrenceRule.generatedCount=1,r=>r.shared.tasks[b].history.pop(),r=>r.shared.tasks[a]={id:a},r=>r.operations.recurringMiddleRemovalsV1.alice['delete-a'].consumedCount=1,r=>r.shared.tasks[root].revision++]){
    const altered=structuredClone(candidate);change(altered);assert.equal(reviewRecurringMiddleRemovalV1(altered,actor.roomId,actor.uid,actor.requestId),false);
  }
  assert.equal(reviewRecurringMiddleRemovalV1(candidate,'room-b',actor.uid,actor.requestId),false);
});
test('requires both original generation receipts and corresponding historical events',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice.first,r=>r.operations.taskLifecycleWrites.alice.second.successorId='wrong',r=>r.shared.tasks[a].history.pop(),r=>r.shared.tasks[b].createdAt=201,r=>r.operations.taskLifecycleWrites.alice.duplicate=r.operations.taskLifecycleWrites.alice.first,r=>r.operations.taskLifecycleWrites.alice.update={kind:'recurring-rule-update',taskKey:root,selectedId:a}]){
    const room=fixture();change(room);assert.equal(build(room),null);
  }
});
test('only first interior deletion is supported, not root, tail, replacement or prior proof',()=>{
  assert.equal(build(fixture(),{...topology,removed:[{...topology.removed[0],id:root}]}),null);
  assert.equal(build(fixture(),{...topology,mode:'replace-tail'}),null);
  assert.equal(build(fixture(),{...topology,consumedCount:1}),null);
  const room=fixture();room.operations.recurringMiddleRemovalsV1={alice:{other:{}}};assert.equal(build(room),null);
  assert.equal(build(fixture(),topology,{...actor,role:'viewer'}),null);
});
test('candidate does not claim an unreviewed dependency or overwrite existing evidence',()=>{
  for(const change of [r=>r.shared.taskStarts={[a]:{date:''}},r=>r.shared.tasks[a].knowledgeId='k',r=>r.operations.taskLifecycleTombstones={[a]:4},r=>r.operations.taskLifecycleWrites.alice['delete-a']={kind:'other'},r=>r.shared.tasks[b].history.push(history('delete-a',300))]){
    const room=fixture();change(room);assert.equal(build(room),null);
  }
});
