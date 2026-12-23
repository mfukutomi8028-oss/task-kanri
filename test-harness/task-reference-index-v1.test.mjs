import test from 'node:test';
import assert from 'node:assert/strict';
import {planTaskReferenceIndex,verifyTaskReferenceIndex} from '../task-reference-index-v1.mjs';
const fixture=()=>({tasks:{root:{id:'root',recurrence:'weekly',nextRecurringTaskId:'child',recurrenceRule:{seriesId:'root'}},child:{id:'child',recurringParentId:'root',recurrenceRule:{seriesId:'root'}},duplicate:{id:'duplicate',duplicateOf:'root'}},schedules:{s:{id:'s',relatedTaskId:'root'}}});
const expected={root:{schedules:{s:true},tasks:{root:{recurrenceSeriesId:true},child:{recurringParentId:true,recurrenceSeriesId:true}},duplicates:{duplicate:true}},child:{tasks:{root:{nextRecurringTaskId:true}}}};
test('canonical index includes schedule, recurrence and duplicate backlinks',()=>{
 const source=fixture(),before=structuredClone(source),result=planTaskReferenceIndex(source);
 assert.equal(result.ok,true);assert.deepEqual(result.taskRefsV1,expected);assert.equal(result.counts.linkedTaskReferences,5);assert.deepEqual(source,before);
});
test('canonical index fails closed for missing, unsafe and self-referencing targets',()=>{
 for(const change of [r=>{r.tasks.child.recurringParentId='missing';},r=>{r.tasks.root.nextRecurringTaskId='root/child';},r=>{r.tasks.duplicate.duplicateOf='__proto__';},r=>{r.tasks.child.recurrenceRule.seriesId='missing';},r=>{r.tasks.child.recurrenceRule=[];},r=>{r.tasks.child.recurringParentId='child';}]){
  const source=fixture();change(source);assert.equal(planTaskReferenceIndex(source).ok,false);
 }
});
test('canonical index detects incomplete or fabricated reverse edges',()=>{
 const source=fixture();assert.equal(verifyTaskReferenceIndex({...source,taskRefsV1:expected}).ok,true);
 for(const change of [r=>{delete r.root.tasks.child.recurringParentId;},r=>{r.root.duplicates.extra=true;},r=>{delete r.root.duplicates;},r=>{r.root.tasks.duplicate={duplicateOf:true};},r=>{delete r.child;},r=>{r.root.schedules.extra=true;}]){
  const index=structuredClone(expected);change(index);assert.equal(verifyTaskReferenceIndex({...source,taskRefsV1:index}).ok,false);
 }
 assert.equal(verifyTaskReferenceIndex(source).ok,false);
});
