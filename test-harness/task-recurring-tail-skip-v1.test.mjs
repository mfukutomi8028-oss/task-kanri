import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRecurringTailSkipV1,reviewRecurringTailSkipV1} from '../security/task-recurring-tail-skip-v1.mjs';
const root='formalTask_root',tail='rec-formalTask_root-2027-01-25',next='rec-formalTask_root-2027-02-25';
const series={root,ids:[root,tail]};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const time=v=>Date.parse(v+'T03:00:00Z');
const generated=time('2027-01-10'),now=time('2027-01-26');
const actor={roomId:'room-a',uid:'alice',requestId:'skip-a',role:'editor',displayName:'Alice',now};
const event=(op,at)=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text:'Private note',createdAt:at});
function fixture(count=4){
  const rule={anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count,endDate:'',seriesId:root};
  const values={title:'Private title',description:'Keep',assignee:'Alice',category:'IT',priority:'\u4e2d',requester:'Bob',dueTime:'09:00',tags:['IT'],checklist:[{id:'check-a',text:'Check',done:true}],pinned:true,knowledgeId:''};
  const row=(id,rev,parent,child,date,at,dueDate)=>({...values,id,revision:rev,recurringParentId:parent,nextRecurringTaskId:child,recurrence:'monthlyDay',recurrenceRule:{...rule,occurrenceDate:date,generatedCount:1},history:[event('finish-a',generated)],createdAt:at,createdBy:'Alice',updatedAt:generated,updatedBy:'Alice',operationId:id,status:id===root?'\u5b8c\u4e86':'\u672a\u7740\u624b',completedAt:0,completedMemo:'',dueDate});
  return {shared:{tasks:{[root]:row(root,2,'',tail,'',time('2027-01-01'),'2027-01-03'),[tail]:row(tail,1,root,'','2027-01-25',generated,'2027-01-27'),other:{id:'other',title:'Keep'}},schedules:{s:{title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{'finish-a':{kind:'recurring-status',taskKey:root,revision:2,digest:'a'.repeat(64),authorUid:'alice',committedAt:generated,successorId:tail,successorDate:'2027-01-25'}}}}};
}
const build=(room=fixture(),who=actor)=>buildRecurringTailSkipV1(room,series,tail,who);
const review=room=>reviewRecurringTailSkipV1(room,actor.roomId,actor.uid,actor.requestId);
test('skips the existing tail and creates the actual next occurrence without resetting historical count',()=>{
  const room=fixture(),before=structuredClone(room),result=build(room);assert.ok(result);assert.deepEqual(room,before);
  const {candidate,proof}=result,rows=candidate.shared.tasks;
  assert.equal(proof.mode,'replace-tail');assert.equal(proof.consumedCount,1);assert.equal(proof.replacement.generatedCount,2);
  assert.equal(Object.hasOwn(rows,tail),false);assert.equal(rows[root].nextRecurringTaskId,next);assert.equal(rows[root].revision,3);assert.equal(rows[root].recurrenceRule.generatedCount,1);
  assert.equal(rows[next].recurringParentId,root);assert.equal(rows[next].recurrenceRule.generatedCount,2);assert.equal(rows[next].dueDate,'2027-02-27');assert.equal(rows[next].dueTime,'09:00');assert.equal(rows[next].status,'\u672a\u7740\u624b');assert.equal(rows[next].checklist[0].done,false);assert.equal(rows[next].pinned,false);
  assert.deepEqual(rows[root].history.slice(0,-1),before.shared.tasks[root].history);assert.equal(candidate.operations.taskLifecycleTombstones[tail],2);assert.deepEqual(candidate.operations.taskLifecycleWrites,before.operations.taskLifecycleWrites);
  assert.deepEqual(rows.other,before.shared.tasks.other);assert.deepEqual(candidate.personal,before.personal);assert.deepEqual(candidate.shared.schedules,before.shared.schedules);assert.ok(!JSON.stringify(proof).includes('Private'));assert.equal(review(candidate),true);
});
test('an exhausted series creates no replacement and retains the original consumed quota',()=>{
  const r=build(fixture(1));assert.ok(r);assert.equal(r.proof.mode,'exhausted');assert.equal(r.proof.replacement,null);assert.equal(r.proof.consumedCount,1);assert.equal(r.candidate.shared.tasks[root].nextRecurringTaskId,'');assert.equal(r.candidate.shared.tasks[root].recurrenceRule.generatedCount,1);assert.equal(review(r.candidate),true);
});
test('rejects replacement collisions and dependencies before removing any row',()=>{
  for(const change of [r=>r.shared.tasks[next]={id:next},r=>r.operations.taskLifecycleTombstones={[next]:2},r=>r.shared.taskStarts={[tail]:{date:''}},r=>r.personal.bob.note=tail,r=>r.shared.schedules.s.relatedTaskId=tail,r=>r.shared.tasks[tail].knowledgeId='k']){const room=fixture();change(room);const before=structuredClone(room);assert.equal(build(room),null);assert.deepEqual(room,before);}
});
test('rejects missing or contradictory generation evidence and unsupported actor or scope',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['finish-a'],r=>r.operations.taskLifecycleWrites.alice.duplicate=r.operations.taskLifecycleWrites.alice['finish-a'],r=>r.shared.tasks[tail].history=[],r=>r.shared.tasks[tail].createdAt++,r=>r.operations.taskLifecycleWrites.alice.update={kind:'recurring-rule-update',taskKey:root,selectedId:tail},r=>r.operations.recurringMiddleRemovalsV1={}]){const room=fixture();change(room);assert.equal(build(room),null);}
  assert.equal(build(fixture(),{...actor,role:'viewer'}),null);assert.equal(buildRecurringTailSkipV1(fixture(),series,root,actor),null);
});
test('immediate proof detects modified successor, restored tail, broken link, receipt and tombstone',()=>{
  for(const change of [r=>r.shared.tasks[next].dueDate='2027-02-28',r=>r.shared.tasks[next].recurrenceRule.generatedCount=1,r=>r.shared.tasks[root].nextRecurringTaskId='',r=>r.shared.tasks[tail]={id:tail},r=>delete r.operations.taskLifecycleTombstones[tail],r=>r.operations.taskLifecycleWrites.alice['finish-a'].digest='b'.repeat(64),r=>r.personal.bob.note=tail]){const result=build();assert.ok(result);change(result.candidate);assert.equal(review(result.candidate),false);}
  assert.equal(reviewRecurringTailSkipV1(build().candidate,'room-b',actor.uid,actor.requestId),false);
});
