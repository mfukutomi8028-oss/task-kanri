import test from 'node:test';
import assert from 'node:assert/strict';
import {planRecurringRemovalProofV1} from '../security/task-recurring-removal-proof-v1.mjs';

const root='formalTask_a',a='rec-formalTask_a-2027-01-25',b='rec-formalTask_a-2027-02-25';
const series={root,ids:[root,a,b]};
const fixture=()=>({shared:{tasks:{
  [root]:{id:root,revision:2,recurringParentId:'',nextRecurringTaskId:a,recurrenceRule:{seriesId:root,occurrenceDate:'',generatedCount:1}},
  [a]:{id:a,revision:3,recurringParentId:root,nextRecurringTaskId:b,recurrenceRule:{seriesId:root,occurrenceDate:'2027-01-25',generatedCount:2}},
  [b]:{id:b,revision:1,recurringParentId:a,nextRecurringTaskId:'',recurrenceRule:{seriesId:root,occurrenceDate:'2027-02-25',generatedCount:2}}
}},operations:{}});
const replacement={date:'2027-03-25',dueDate:'2027-03-27',dueTime:'09:00',generatedCount:3};
const exhausted={date:'',dueDate:'',dueTime:'',generatedCount:2};
const plan=(room,selected,scope,next=null)=>planRecurringRemovalProofV1(room,series,selected,scope,next);

test('middle occurrence keeps its already generated successor and historical slot',()=>{
  const room=fixture(),before=structuredClone(room),p=plan(room,a,'one');
  assert.equal(p.mode,'keep-existing');assert.deepEqual(p.survivorIds,[root,b]);
  assert.deepEqual(p.removed,[{id:a,revision:4,parentId:root,nextId:b,occurrenceDate:'2027-01-25',generatedCount:2}]);
  assert.equal(p.consumedCount,2);assert.equal(p.replacement,null);assert.equal(p.requiresRootProof,false);assert.deepEqual(room,before);
});
test('deleting the root alone preserves the need for its original identity proof',()=>{
  const p=plan(fixture(),root,'one');assert.equal(p.mode,'keep-existing');assert.equal(p.requiresRootProof,true);assert.deepEqual(p.survivorIds,[a,b]);
});
test('following deletion stops future generation without refunding consumed slots',()=>{
  const p=plan(fixture(),a,'following');assert.equal(p.mode,'stop');assert.equal(p.stopAfterId,root);assert.deepEqual(p.survivorIds,[root]);assert.equal(p.consumedCount,2);assert.equal(p.replacement,null);
  assert.equal(plan(fixture(),root,'all').mode,'stop');
});
test('tail skip consumes one new slot and binds deterministic replacement date and deadline',()=>{
  const p=plan(fixture(),b,'one',replacement);assert.equal(p.mode,'replace-tail');assert.equal(p.consumedCount,2);assert.deepEqual(p.replacement,{id:'rec-formalTask_a-2027-03-25',...replacement});
  assert.equal(plan(fixture(),b,'one',exhausted).mode,'exhausted');
  assert.equal(plan(fixture(),b,'one'),null);assert.equal(plan(fixture(),b,'one',{...replacement,generatedCount:2}),null);
});
test('stale, malformed or conflicting proof input fails closed',()=>{
  for(const modify of [r=>r.shared.tasks[a].nextRecurringTaskId='',r=>r.shared.tasks[b].recurrenceRule.generatedCount=1,r=>r.shared.tasks[b].recurrenceRule.occurrenceDate='2027-02-30',r=>r.shared.tasks[a].revision=Number.MAX_SAFE_INTEGER-1,r=>r.operations.taskLifecycleTombstones={[a]:4}]){
    const room=fixture();modify(room);assert.equal(plan(room,a,'one'),null);
  }
  const room=fixture();room.operations.taskLifecycleTombstones={'rec-formalTask_a-2027-03-25':2};assert.equal(plan(room,b,'one',replacement),null);
  assert.equal(plan(fixture(),a,'one',replacement),null);assert.equal(plan(fixture(),a,'following',replacement),null);
  assert.equal(plan(fixture(),b,'one',{...replacement,date:'2027-01-25'}),null);
});
