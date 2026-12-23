import test from 'node:test';
import assert from 'node:assert/strict';
import {planInitialScheduleTaskRefs,verifyScheduleTaskRefsStage} from '../security/native-login-schedule-task-refs-v1.mjs';

const room=()=>({meta:{users:['Alice']},tasks:{root:{id:'root',recurrence:'weekly',nextRecurringTaskId:'child',recurrenceRule:{seriesId:'root'}},child:{id:'child',recurringParentId:'root',recurrenceRule:{seriesId:'root'}},duplicate:{id:'duplicate',duplicateOf:'root'}},schedules:{s:{id:'s',relatedTaskId:'root'}}});
const expected={root:{schedules:{s:true},tasks:{root:{recurrenceSeriesId:true},child:{recurringParentId:true,recurrenceSeriesId:true}},duplicates:{duplicate:true}},child:{tasks:{root:{nextRecurringTaskId:true}}}};

test('initial index includes incoming recurrence and duplicate task references',()=>{
 const source=room(),before=structuredClone(source),result=planInitialScheduleTaskRefs(source);
 assert.equal(result.status,'CLEAR');assert.deepEqual(result.taskRefsV1,expected);
 assert.equal(result.counts.linkedTaskReferences,5);assert.equal(result.counts.referencedTasks,2);assert.deepEqual(source,before);
});
test('initial index rejects missing or unsafe incoming task targets',()=>{
 for(const mutate of [
  r=>{r.tasks.child.recurringParentId='missing';},r=>{r.tasks.root.nextRecurringTaskId='root/child';},
  r=>{r.tasks.duplicate.duplicateOf='__proto__';},r=>{r.tasks.child.recurrenceRule.seriesId='missing';},
  r=>{r.tasks.child.recurrenceRule=[];},r=>{r.tasks.child.recurringParentId='child';}
 ]){
  const source=room();mutate(source);const result=planInitialScheduleTaskRefs(source);
  assert.equal(result.status,'REVIEW');assert.equal(Object.hasOwn(result,'taskRefsV1'),false);
 }
});
test('staged index detects omitted or fabricated task reference edges',()=>{
 const source=room(),good={...structuredClone(source),taskRefsV1:expected,taskRefsV1Meta:planInitialScheduleTaskRefs(source).taskRefsV1Meta};
 assert.equal(verifyScheduleTaskRefsStage(source,good).status,'MATCH');
 for(const mutate of [r=>{delete r.taskRefsV1.root.tasks.child.recurringParentId;},r=>{r.taskRefsV1.root.duplicates.extra=true;},r=>{delete r.taskRefsV1.root.duplicates;},r=>{r.taskRefsV1.root.tasks.duplicate={duplicateOf:true};},r=>{delete r.taskRefsV1.child;}]){
  const staged=structuredClone(good);mutate(staged);assert.equal(verifyScheduleTaskRefsStage(source,staged).status,'DIFFERENT');
 }
});
