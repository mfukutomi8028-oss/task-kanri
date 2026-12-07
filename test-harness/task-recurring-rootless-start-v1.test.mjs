import test from 'node:test';
import assert from 'node:assert/strict';
import {appendRecurringTaskStartsV1} from '../security/task-recurring-start-projection-v1.mjs';
const root='formalTask_'+'a'.repeat(64),a='rec-'+root+'-2027-01-25',b='rec-'+root+'-2027-02-25';
const rule={anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',seriesId:root};
function row(id,date,parent,next,count){return {id,operationId:id,recurrence:'monthlyDay',recurrenceRule:{...rule,occurrenceDate:date,generatedCount:count},recurringParentId:parent,nextRecurringTaskId:next};}
const head=()=>row(a,'2027-01-25','','',1);
const pair=()=>[row(a,'2027-01-25','',b,2),row(b,'2027-02-25',a,'',2)];
test('sole-root replacement remains reserved on its occurrence date without a live parent',()=>{
  const tasks=[head(),{id:'other',title:'Keep'}],before=structuredClone(tasks);
  assert.deepEqual(appendRecurringTaskStartsV1([],tasks),[{id:a,date:'2027-01-25'}]);assert.deepEqual(tasks,before);
});
test('existing descendants retain their starts after original root removal',()=>{
  assert.deepEqual(appendRecurringTaskStartsV1([],pair()),[{id:a,date:'2027-01-25'},{id:b,date:'2027-02-25'}]);
});
test('explicit start and intentional clear take precedence without duplicate entries',()=>{
  for(const date of ['', '2027-01-28']){const explicit=[{id:a,date}],before=structuredClone(explicit);assert.deepEqual(appendRecurringTaskStartsV1(explicit,pair()),[{id:a,date},{id:b,date:'2027-02-25'}]);assert.deepEqual(explicit,before);}
});
test('malformed or ambiguous parentless head cannot infer a new start',()=>{
  for(const changed of [{...head(),id:'fake'},{...head(),operationId:'fake'},{...head(),recurringParentId:undefined},{...head(),recurrenceRule:{...head().recurrenceRule,generatedCount:0}},{...head(),recurrenceRule:{...head().recurrenceRule,occurrenceDate:'2027-02-30'}}])assert.deepEqual(appendRecurringTaskStartsV1([],[changed]),[]);
  assert.deepEqual(appendRecurringTaskStartsV1([],[head(),row(root,'','','',0)]),[]);
  assert.deepEqual(appendRecurringTaskStartsV1([],[head(),row(b,'2027-02-25','','',2)]),[]);
  assert.deepEqual(appendRecurringTaskStartsV1([],[{...head(),nextRecurringTaskId:b}]),[]);
});
test('rootless inferred start observes existing projection capacity',()=>{
  const explicit=Array.from({length:500},(_,i)=>({id:'other-'+i,date:''}));assert.equal(appendRecurringTaskStartsV1(explicit,[head()]),null);
});
