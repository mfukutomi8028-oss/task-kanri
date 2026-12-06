import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRecurringRootRemovalV1,reviewRecurringRootRemovalV1} from '../security/task-recurring-root-removal-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const root='formalTask_'+hash(['alice','create-a']),next='rec-'+root+'-2027-01-25';
const series={root,ids:[root]};
const time=v=>Date.parse(v+'T03:00:00Z');
const created=time('2027-01-01'),now=time('2027-01-10');
const actor={uid:'alice',roomId:'room-a',requestId:'remove-root',role:'editor',displayName:'Alice',now};
const rule={anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',seriesId:root,occurrenceDate:'',generatedCount:0};
function fixture(){return {shared:{tasks:{[root]:{id:root,operationId:root,revision:1,title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:'\u672a\u7740\u624b',priority:'\u4e2d',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{id:'check-a',text:'Check',done:true}],pinned:true,knowledgeId:'',recurrence:'monthlyDay',recurrenceRule:{...rule},recurringParentId:'',nextRecurringTaskId:'',createdAt:created,createdBy:'Alice',updatedAt:created,updatedBy:'Alice',completedAt:0,completedMemo:'',history:[{id:'taskAction_'+hash(['alice','create-a']),author:'Alice',text:'\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002',createdAt:created}]},other:{id:'other',title:'Keep'}},schedules:{s:{title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{'create-a':{kind:'create-recurring',taskKey:root,revision:1,digest:'a'.repeat(64),authorUid:'alice',committedAt:created,recurrenceDigest:'b'.repeat(64)}}}}};}
const build=(room=fixture(),who=actor)=>buildRecurringRootRemovalV1(room,series,root,who);
const review=room=>reviewRecurringRootRemovalV1(room,actor.roomId,actor.uid,actor.requestId);
test('sole root deletion creates the next occurrence with the original series identity and deadline offset',()=>{
  const room=fixture(),before=structuredClone(room),result=build(room);assert.ok(result);assert.deepEqual(room,before);
  const {candidate,proof}=result,tasks=candidate.shared.tasks,child=tasks[next];
  assert.equal(Object.hasOwn(tasks,root),false);assert.ok(child);assert.equal(child.id,next);assert.equal(child.recurringParentId,'');assert.equal(child.nextRecurringTaskId,'');assert.equal(child.recurrenceRule.seriesId,root);assert.equal(child.recurrenceRule.occurrenceDate,'2027-01-25');assert.equal(child.recurrenceRule.generatedCount,1);assert.equal(child.dueDate,'2027-01-27');assert.equal(child.dueTime,'09:00');assert.equal(child.status,'\u672a\u7740\u624b');assert.equal(child.pinned,false);assert.equal(child.checklist[0].done,false);assert.equal(child.revision,1);assert.equal(proof.consumedCount,0);assert.equal(proof.replacement.id,next);assert.equal(proof.replacement.generatedCount,1);assert.equal(candidate.operations.taskLifecycleTombstones[root],2);assert.deepEqual(candidate.operations.taskLifecycleWrites,before.operations.taskLifecycleWrites);assert.deepEqual(tasks.other,before.shared.tasks.other);assert.deepEqual(candidate.personal,before.personal);assert.ok(!JSON.stringify(proof).includes('Inspection'));assert.equal(review(candidate),true);
});
test('if the date limit has expired the replacement path does not create a task',()=>{
  const room=fixture();Object.assign(room.shared.tasks[root].recurrenceRule,{endMode:'date',endDate:'2027-01-05'});assert.equal(build(room),null);
});
test('rejects collisions, dependencies, incomplete creation evidence and other unsupported histories',()=>{
  for(const change of [r=>r.shared.tasks[next]={id:next},r=>r.operations.taskLifecycleTombstones={[next]:2},r=>r.shared.taskStarts={[root]:{date:''}},r=>r.personal.bob.note=root,r=>r.shared.schedules.s.relatedTaskId=root,r=>r.shared.tasks[root].knowledgeId='knowledge',r=>delete r.operations.taskLifecycleWrites.alice['create-a'],r=>r.operations.taskLifecycleWrites.alice.update={kind:'recurring-rule-update',taskKey:root,selectedId:root},r=>r.operations.recurringTailSkipsV1={}]){const room=fixture();change(room);const before=structuredClone(room);assert.equal(build(room),null);assert.deepEqual(room,before);}
  assert.equal(build(fixture(),{...actor,role:'viewer'}),null);
});
test('replacement proof detects corrupted task content, identity, receipt or tombstone',()=>{
  for(const change of [r=>r.shared.tasks[next].dueDate='2027-01-28',r=>r.shared.tasks[next].recurrenceRule.generatedCount=0,r=>r.shared.tasks[next].recurringParentId=root,r=>r.shared.tasks[next].history=[],r=>r.shared.tasks[root]={id:root},r=>delete r.operations.taskLifecycleTombstones[root],r=>r.operations.taskLifecycleWrites.alice['create-a'].digest='c'.repeat(64),r=>r.personal.bob.note=root]){const result=build();assert.ok(result);change(result.candidate);assert.equal(review(result.candidate),false);}
});
