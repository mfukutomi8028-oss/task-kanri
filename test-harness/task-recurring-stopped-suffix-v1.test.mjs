import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRecurringStoppedSuffixV1,reviewRecurringStoppedSuffixV1} from '../security/task-recurring-stopped-suffix-v1.mjs';

const root='formalTask_example',a='rec-formalTask_example-2027-01-25',b='rec-formalTask_example-2027-02-25',c='rec-formalTask_example-2027-03-25';
const series={root,ids:[root,a,b,c]};
const actor={uid:'alice',roomId:'room-a',requestId:'stop-a',role:'editor',displayName:'Alice',now:500};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const event=(op,at)=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text:'Private note',createdAt:at});
const row=(id,revision,parent,next,date,count,createdAt,history)=>({id,revision,recurringParentId:parent,nextRecurringTaskId:next,recurrence:'monthlyDay',recurrenceRule:{seriesId:root,occurrenceDate:date,generatedCount:count,endMode:'unlimited'},history,createdAt,createdBy:'Alice',updatedAt:createdAt,operationId:id,title:'Private title',status:'open',knowledgeId:''});
const receipt=(taskKey,revision,successorId,successorDate,committedAt)=>({kind:'recurring-status',taskKey,revision,successorId,successorDate,committedAt,authorUid:'alice',digest:'a'.repeat(64)});
function fixture(){
  return {shared:{tasks:{[root]:row(root,2,'',a,'',1,10,[event('first',100)]),[a]:row(a,2,root,b,'2027-01-25',2,100,[event('first',100),event('second',200)]),[b]:row(b,2,a,c,'2027-02-25',3,200,[event('second',200),event('third',300)]),[c]:row(c,1,b,'','2027-03-25',3,300,[event('third',300)]),other:{id:'other',title:'Keep'}},schedules:{keep:{title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{first:receipt(root,2,a,'2027-01-25',100),second:receipt(a,2,b,'2027-02-25',200),third:receipt(b,2,c,'2027-03-25',300)}}}};
}
const build=(room=fixture(),selected=b,who=actor)=>buildRecurringStoppedSuffixV1(room,series,selected,who);
const review=room=>reviewRecurringStoppedSuffixV1(room,actor.roomId,actor.uid,actor.requestId);

test('following removal keeps earlier tasks and consumed quota while stopping the chain',()=>{
  const room=fixture(),before=structuredClone(room),result=build(room);assert.ok(result);assert.deepEqual(room,before);
  const {candidate,proof}=result,tasks=candidate.shared.tasks;
  assert.deepEqual(Object.keys(tasks).sort(),[root,a,'other'].sort());assert.deepEqual(tasks[root],room.shared.tasks[root]);
  assert.equal(tasks[a].nextRecurringTaskId,'');assert.equal(tasks[a].revision,3);assert.equal(tasks[a].recurrenceRule.generatedCount,2);assert.equal(tasks[a].recurrenceRule.endMode,'unlimited');
  assert.deepEqual(tasks[a].history.slice(0,-1),room.shared.tasks[a].history);assert.equal(tasks[a].history.at(-1).createdAt,500);
  assert.deepEqual(candidate.operations.taskLifecycleTombstones,{[b]:3,[c]:2});assert.deepEqual(candidate.operations.taskLifecycleWrites,room.operations.taskLifecycleWrites);
  assert.deepEqual(candidate.personal,room.personal);assert.deepEqual(candidate.shared.schedules,room.shared.schedules);
  assert.equal(proof.stopAfterId,a);assert.equal(proof.consumedCount,3);assert.deepEqual(proof.removed.map(r=>r.id),[b,c]);assert.equal(proof.edges.length,2);assert.ok(!JSON.stringify(proof).includes('Private'));
  assert.equal(review(candidate),true);
});
test('following scope from the first child or last child retains the historical root and stops generation',()=>{
  for(const [selected,stopAfter,removedCount] of [[a,root,3],[c,b,1]]){
    const result=build(fixture(),selected);assert.ok(result);assert.equal(result.proof.stopAfterId,stopAfter);assert.equal(result.proof.removed.length,removedCount);assert.equal(result.proof.consumedCount,3);assert.equal(review(result.candidate),true);
  }
  assert.equal(build(fixture(),root),null);
});
test('rejects external dependencies or an unreviewed original generation receipt',()=>{
  for(const change of [r=>r.shared.taskStarts={[b]:{date:''}},r=>r.shared.schedules.s={relatedTaskId:b},r=>r.personal.bob.inbox={note:{taskId:c}},r=>r.shared.tasks[b].knowledgeId='knowledge',r=>delete r.operations.taskLifecycleWrites.alice.second,r=>r.operations.taskLifecycleWrites.alice.third.successorDate='2027-03-26',r=>r.operations.taskLifecycleWrites.alice.duplicate=r.operations.taskLifecycleWrites.alice.second,r=>r.shared.tasks[b].history.pop(),r=>r.operations.taskLifecycleWrites.alice.rule={kind:'recurring-rule-update',taskKey:root,selectedId:b}]){
    const room=fixture();change(room);assert.equal(build(room),null);
  }
});
test('stopped proof refuses changed survivors, altered receipt or tombstone and resurrection',()=>{
  for(const change of [r=>r.shared.tasks[a].nextRecurringTaskId=b,r=>r.shared.tasks[a].recurrenceRule.generatedCount=1,r=>r.shared.tasks[a].title='Changed',r=>delete r.operations.taskLifecycleTombstones[c],r=>r.operations.taskLifecycleWrites.alice.third.digest='b'.repeat(64),r=>r.shared.tasks[b]={id:b},r=>r.shared.tasks.new={id:'new',recurrenceRule:{seriesId:root}},r=>r.personal.bob.inbox={note:{taskId:c}},r=>r.operations.recurringStoppedSuffixV1.alice['stop-a'].consumedCount=2]){
    const result=build();assert.ok(result);const room=result.candidate;change(room);assert.equal(review(room),false);
  }
  assert.equal(reviewRecurringStoppedSuffixV1(build().candidate,'room-b',actor.uid,actor.requestId),false);
});
test('rejects stale or unsupported actors and prior candidate ledgers',()=>{
  assert.equal(build(fixture(),b,{...actor,role:'viewer'}),null);assert.equal(build(fixture(),b,{...actor,now:250}),null);assert.equal(build(fixture(),b,{...actor,requestId:'second'}),null);
  for(const field of ['recurringStoppedSuffixV1','recurringMiddleRemovalsV1']){const room=fixture();room.operations[field]={};assert.equal(build(room),null);}
});
