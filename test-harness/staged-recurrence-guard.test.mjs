import test from 'node:test';
import assert from 'node:assert/strict';
import {isExplicitNonrecurringTask} from '../security/staged-recurrence-guard.mjs';

const id='ordinary';
const task={id,recurrence:'none',recurrenceRule:{seriesId:id},recurringParentId:'',nextRecurringTaskId:''};
for(const [name,fields] of [
  ['parent reference',{recurringParentId:id}],
  ['next occurrence reference',{nextRecurringTaskId:id}],
  ['series reference',{recurrenceRule:{seriesId:id}}]
]){
  test('ordinary row with incoming '+name+' is not standalone',()=>{
    const tasks={[id]:structuredClone(task),other:{id:'other',...fields}};
    const before=structuredClone(tasks);
    assert.equal(isExplicitNonrecurringTask(tasks[id],id,tasks),false);
    assert.deepEqual(tasks,before);
  });
}
test('ordinary row remains eligible with unrelated references and exact self series',()=>{
  const tasks={[id]:task,other:{id:'other',recurringParentId:'ordinary2',nextRecurringTaskId:'otherNext',recurrenceRule:{seriesId:'otherSeries'},description:'ordinary',knowledgeId:id}};
  assert.equal(isExplicitNonrecurringTask(task,id,tasks),true);
  assert.equal(isExplicitNonrecurringTask(task,id),true);
});
test('an invalid collection supplied to the guard is not treated as reviewed',()=>{
  for(const tasks of [null,[],42])assert.equal(isExplicitNonrecurringTask(task,id,tasks),false);
});
test('row-level recurrence restrictions are still enforced in the collection-aware check',()=>{
  const active={...task,recurrenceRule:{seriesId:id,generatedCount:1}};
  assert.equal(isExplicitNonrecurringTask(active,id,{[id]:active}),false);
});
