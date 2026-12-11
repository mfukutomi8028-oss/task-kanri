import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRecurringRootRemovalV1,reviewRecurringRootRemovalV1} from '../security/task-recurring-root-removal-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const root='formalTask_'+hash(['alice','create-a']),a='rec-'+root+'-2027-01-25',b='rec-'+root+'-2027-02-25';
const series={root,ids:[root,a,b]};
const actor={uid:'alice',roomId:'room-a',requestId:'remove-root',role:'editor',displayName:'Alice',now:400};
const event=(op,at,text='Private note')=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text,createdAt:at});
const rule={anchorDate:'2027-01-01',interval:1,monthDay:25,endMode:'count',count:4,seriesId:root};
const row=(id,rev,parent,next,date,count,createdAt,history)=>({id,revision:rev,recurringParentId:parent,nextRecurringTaskId:next,recurrence:'monthlyDay',recurrenceRule:{...rule,occurrenceDate:date,generatedCount:count},history,createdAt,createdBy:'Alice',updatedAt:createdAt,operationId:id,title:id===root?'Deleted private title':'Keep',description:id===root?'Deleted private description':'Keep',knowledgeId:''});
const statusReceipt=(taskKey,revision,successorId,successorDate,committedAt)=>({kind:'recurring-status',taskKey,revision,digest:'a'.repeat(64),authorUid:'alice',committedAt,successorId,successorDate});
function fixture(){return {shared:{tasks:{[root]:row(root,2,'',a,'',1,10,[event('create-a',10,'\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002'),event('first',100)]),[a]:row(a,2,root,b,'2027-01-25',2,100,[event('first',100),event('second',200)]),[b]:row(b,1,a,'','2027-02-25',2,200,[event('second',200)]),other:{id:'other',title:'Keep'}},schedules:{s:{title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{'create-a':{kind:'create-recurring',taskKey:root,revision:1,digest:'a'.repeat(64),authorUid:'alice',committedAt:10,recurrenceDigest:'b'.repeat(64)},first:statusReceipt(root,2,a,'2027-01-25',100),second:statusReceipt(a,2,b,'2027-02-25',200)}}}};}
const build=(room=fixture(),who=actor)=>buildRecurringRootRemovalV1(room,series,root,who);
const review=room=>reviewRecurringRootRemovalV1(room,actor.roomId,actor.uid,actor.requestId);
test('removing the root retains the same series identity and every generated slot without keeping deleted content',()=>{
  const room=fixture(),before=structuredClone(room),result=build(room);assert.ok(result);assert.deepEqual(room,before);
  const {candidate,proof}=result,t=candidate.shared.tasks;
  assert.equal(Object.hasOwn(t,root),false);assert.equal(t[a].recurringParentId,'');assert.equal(t[a].nextRecurringTaskId,b);assert.equal(t[a].recurrenceRule.seriesId,root);assert.equal(t[a].recurrenceRule.generatedCount,2);assert.equal(t[a].revision,3);assert.deepEqual(t[a].history.slice(0,-1),before.shared.tasks[a].history);assert.deepEqual(t[b],before.shared.tasks[b]);assert.deepEqual(t.other,before.shared.tasks.other);assert.deepEqual(candidate.personal,before.personal);assert.deepEqual(candidate.shared.schedules,before.shared.schedules);
  assert.equal(candidate.operations.taskLifecycleTombstones[root],3);assert.deepEqual(candidate.operations.taskLifecycleWrites,before.operations.taskLifecycleWrites);assert.equal(proof.root,root);assert.equal(proof.consumedCount,2);assert.equal(proof.creation.uid,'alice');assert.equal(proof.creation.op,'create-a');assert.equal(proof.edges.length,2);assert.ok(!JSON.stringify(proof).includes('Deleted private'));assert.equal(review(candidate),true);
});
test('a series with only one generated child retains that child and the original count',()=>{
  const room=fixture();delete room.shared.tasks[b];delete room.operations.taskLifecycleWrites.alice.second;const row=room.shared.tasks[a];row.nextRecurringTaskId='';row.revision=1;row.recurrenceRule.generatedCount=1;row.history.pop();
  const result=buildRecurringRootRemovalV1(room,{root,ids:[root,a]},root,actor);assert.ok(result);assert.equal(result.proof.consumedCount,1);assert.equal(result.candidate.shared.tasks[a].recurringParentId,'');assert.equal(review(result.candidate),true);
});
test('missing or contradictory creation and generation evidence cannot produce a removal candidate',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['create-a'],r=>r.operations.taskLifecycleWrites.alice['create-a'].committedAt++,r=>r.shared.tasks[root].history.shift(),r=>delete r.operations.taskLifecycleWrites.alice.first,r=>r.operations.taskLifecycleWrites.alice.second.successorDate='2027-02-26',r=>r.shared.tasks[a].history.shift(),r=>r.shared.tasks[b].recurrenceRule.count=3,r=>r.operations.taskLifecycleWrites.alice.duplicate=r.operations.taskLifecycleWrites.alice.first]){const room=fixture();change(room);assert.equal(build(room),null);}
});
test('only structural references to the root identity survive; other references and unsupported cases fail closed',()=>{
  for(const change of [r=>r.personal.bob.note=root,r=>r.shared.schedules.s.relatedTaskId=root,r=>r.shared.tasks[a].description=root,r=>r.shared.taskStarts={[root]:{date:''}},r=>r.shared.tasks[root].knowledgeId='knowledge',r=>r.operations.recurringTailSkipsV1={},r=>r.operations.taskLifecycleWrites.alice.rule={kind:'recurring-rule-update',taskKey:root,selectedId:a}]){const room=fixture();change(room);assert.equal(build(room),null);}
  assert.equal(build(fixture(),{...actor,role:'viewer'}),null);assert.equal(buildRecurringRootRemovalV1(fixture(),series,a,actor),null);assert.equal(buildRecurringRootRemovalV1(fixture(),{root,ids:[root]},root,actor),null);
});
test('historical identity proof detects modified receipts, survivor state, tombstones and new references',()=>{
  for(const change of [r=>r.shared.tasks[root]={id:root},r=>delete r.operations.taskLifecycleTombstones[root],r=>r.operations.taskLifecycleWrites.alice['create-a'].recurrenceDigest='c'.repeat(64),r=>r.operations.taskLifecycleWrites.alice.second.digest='c'.repeat(64),r=>r.shared.tasks[a].recurringParentId=root,r=>r.shared.tasks[b].title='Changed',r=>r.personal.bob.note=root,r=>r.shared.tasks.extra={id:'extra',recurrenceRule:{seriesId:root}}]){const result=build();assert.ok(result);change(result.candidate);assert.equal(review(result.candidate),false);}
  assert.equal(reviewRecurringRootRemovalV1(build().candidate,'room-b',actor.uid,actor.requestId),false);
});
