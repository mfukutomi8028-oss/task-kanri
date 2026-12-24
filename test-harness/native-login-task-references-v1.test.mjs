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
test('initial index rejects unsafe incoming task targets and missing ones that no series explains',()=>{
 for(const mutate of [
  r=>{delete r.tasks.child.recurrenceRule;r.tasks.child.recurringParentId='missing';},r=>{r.tasks.root.nextRecurringTaskId='root/child';},
  r=>{r.tasks.duplicate.duplicateOf='__proto__';},r=>{r.tasks.duplicate.duplicateOf='missing';},
  // Two series claim the same deleted task: neither claim can be proved.
  r=>{r.tasks.child.nextRecurringTaskId='missing';Object.assign(r.tasks.duplicate,{duplicateOf:'',nextRecurringTaskId:'missing',recurrenceRule:{seriesId:'duplicate'}});},
  r=>{r.tasks.child.recurrenceRule=[];},r=>{r.tasks.child.recurringParentId='child';}
 ]){
  const source=room();mutate(source);const result=planInitialScheduleTaskRefs(source);
  assert.equal(result.status,'REVIEW');assert.equal(Object.hasOwn(result,'taskRefsV1'),false);
 }
});
test('a deleted recurring neighbour receives one receipt that names its series',()=>{
 const source=room();source.tasks.child.nextRecurringTaskId='gone';source.taskStarts={gone:{date:'2026-12-01',revision:4}};
 const before=structuredClone(source),plan=planInitialScheduleTaskRefs(source);
 assert.equal(plan.status,'CLEAR');assert.equal(plan.counts.deletedTaskReceipts,1);assert.deepEqual(source,before);
 assert.deepEqual(plan.taskDeletionV1,{gone:{actorUid:'pre-cutover',deletedBy:'\u79fb\u884c\u524d',deletedAt:1,taskRevision:1,startRevision:4,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:'root'}});
 const good={...structuredClone(source),taskRefsV1:plan.taskRefsV1,taskRefsV1Meta:plan.taskRefsV1Meta,taskDeletionV1:plan.taskDeletionV1};
 assert.equal(verifyScheduleTaskRefsStage(source,good).status,'MATCH');
 for(const mutate of [r=>{delete r.taskDeletionV1;},r=>{r.taskDeletionV1.gone.recurrenceSeriesId='child';},r=>{r.taskDeletionV1.extra=r.taskDeletionV1.gone;}]){const staged=structuredClone(good);mutate(staged);assert.equal(verifyScheduleTaskRefsStage(source,staged).issues.deletionReceiptMismatch,1);}
});
test('staged index detects omitted or fabricated task reference edges',()=>{
 const source=room(),good={...structuredClone(source),taskRefsV1:expected,taskRefsV1Meta:planInitialScheduleTaskRefs(source).taskRefsV1Meta};
 assert.equal(verifyScheduleTaskRefsStage(source,good).status,'MATCH');
 for(const mutate of [r=>{delete r.taskRefsV1.root.tasks.child.recurringParentId;},r=>{r.taskRefsV1.root.duplicates.extra=true;},r=>{delete r.taskRefsV1.root.duplicates;},r=>{r.taskRefsV1.root.tasks.duplicate={duplicateOf:true};},r=>{delete r.taskRefsV1.child;}]){
  const staged=structuredClone(good);mutate(staged);assert.equal(verifyScheduleTaskRefsStage(source,staged).status,'DIFFERENT');
 }
});
