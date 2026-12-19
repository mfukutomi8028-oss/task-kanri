import test from 'node:test';
import assert from 'node:assert/strict';
import * as recurring from '../board-recurring-task-v1.mjs';
import {planTaskReferenceIndex,verifyTaskReferenceIndex} from '../task-reference-index-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const prefix='rooms/room-a/',path=prefix+'tasks/root',edge=prefix+'taskRefsV1/root/tasks/root/recurrenceSeriesId';
const now=1000;
const rule=(mode,seriesId=mode==='none'?'':'root')=>({interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:14,anchorDate:mode==='none'?'':'2026-12-14',occurrenceDate:'',seriesId,endMode:'count',count:4,endDate:'',generatedCount:0,selectedDates:[]});
function rebuild(root){
 const result=planTaskReferenceIndex(root);assert.equal(result.ok,true,JSON.stringify(result));root.taskRefsV1=result.taskRefsV1;
}
function fixture(mode='none',implicit=false){
 const task={id:'root',title:'Keep title',status:'Open',revision:2,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,knowledgeId:'guide',recurrence:mode,recurrenceRule:rule(mode,implicit?'':undefined),nextRecurringTaskId:'',recurringParentId:'',operationId:''};
 const root={tasks:{root:task},schedules:{schedule:{id:'schedule',relatedTaskId:'root'}},taskRefsV1:null,taskRefsV1Meta:{version:1,complete:true,initialTaskCount:1,initialScheduleCount:1,initialLinkedSchedules:1,initialLinkedTaskReferences:mode==='none'?0:1},workflowSharedV1:null,taskDeletionV1:null};rebuild(root);
 return {scope,roomId:scope.roomId,root,id:'root',expectedRevision:2,recurrence:mode==='none'?'daily':'none',recurrenceRule:rule(mode==='none'?'daily':'none'),now};
}
const plan=input=>recurring.planFormalRecurringRootEdit(input);
const expectedRecord=(input,seriesId)=>({...input.root.tasks.root,revision:3,updatedBy:'Alice',updatedAt:now,recurrence:input.recurrence,recurrenceRule:{...input.recurrenceRule,seriesId}});
function check(input,seriesId,edgeValue){
 const before=structuredClone(input),result=plan(input),expected={[path]:expectedRecord(input,seriesId)};
 if(edgeValue!==undefined)expected[edge]=edgeValue;
 assert.deepEqual(result,{ok:true,patch:expected});assert.deepEqual(input,before);
 const after=structuredClone(input.root);after.tasks.root=result.patch[path];
 if(edgeValue===true)after.taskRefsV1.root.tasks={root:{recurrenceSeriesId:true}};
 if(edgeValue===null)delete after.taskRefsV1.root.tasks;
 assert.deepEqual(after.taskRefsV1.root.schedules,{schedule:true});assert.equal(verifyTaskReferenceIndex(after).ok,true);
}
test('enabling recurrence on an independent task adds only its own reference',()=>check(fixture(),'root',true));
test('disabling recurrence on an unused explicit or implicit root removes only its self reference',()=>{
 for(const implicit of [false,true])check(fixture('daily',implicit),'',null);
});
test('changing recurrence mode on an unused root preserves raw identity and leaves references untouched',()=>{
 for(const implicit of [false,true]){const input=fixture('daily',implicit);input.recurrence='weekly';input.recurrenceRule=rule('weekly');check(input,implicit?'':'root',undefined);}
});
test('refuses stale, incomplete, fenced, completed or workflow-protected roots',()=>{
 for(const change of [x=>{x.expectedRevision=1;},x=>{delete x.root.taskRefsV1;},x=>{x.root.taskRefsV1Meta.complete=false;},x=>{x.root.taskRefsV1={};},x=>{x.root.taskDeletionV1={root:{taskRevision:2}};},x=>{x.root.taskDeletionV1={'rec-root-2026-12-15':{taskRevision:2}};},x=>{x.root.tasks.root.status='\u5b8c\u4e86';},x=>{x.root.workflowSharedV1={workflow:{}};},x=>{x.root.tasks.root.recurrenceRule.generatedCount=1;},x=>{x.root.tasks.root.operationId='old';}]){
  const input=fixture('daily');change(input);const before=structuredClone(input),result=plan(input);assert.equal(result.ok,false);assert.equal(result.patch,undefined);assert.deepEqual(input,before);
 }
});
test('refuses a descendant or duplicate relation even with a consistent index',()=>{
 for(const fields of [{recurringParentId:'root'},{recurrence:'daily',recurrenceRule:rule('daily')},{duplicateOf:'root'}]){
  const input=fixture('daily');input.root.tasks.child={id:'child',revision:1,...fields};rebuild(input.root);assert.equal(plan(input).ok,false);
 }
 const input=fixture('daily');input.root.tasks.other={id:'other',revision:1};input.root.tasks.root.recurringParentId='other';rebuild(input.root);assert.equal(plan(input).ok,false);
});
test('refuses malformed scope, modes, rules, foreign identities and non-graph edits',()=>{
 for(const change of [x=>{x.scope={...scope,role:'viewer'};},x=>{x.roomId='other';},x=>{x.recurrence='unknown';},x=>{x.recurrenceRule.seriesId='other';},x=>{x.recurrenceRule.generatedCount=1;},x=>{x.recurrenceRule.anchorDate='2026-02-30';},x=>{x.recurrenceRule.count=201;},x=>{x.recurrenceRule.selectedDates=['2026-12-15'];},x=>{x.recurrence='none';x.recurrenceRule=rule('none');}]){
  const input=fixture();change(input);assert.equal(plan(input).ok,false);
 }
});

test('new root edit accepts an independently verified historical reference elsewhere in the room',()=>{
 const input=fixture(),root=input.root;
 root.tasks['rec-old-2026-12-15']={id:'rec-old-2026-12-15',revision:1,recurrence:'daily',recurrenceRule:{seriesId:'old'},recurringParentId:'old'};
 root.taskRefsV1.old={tasks:{'rec-old-2026-12-15':{recurringParentId:true,recurrenceSeriesId:true}}};
 root.taskDeletionV1={old:{actorUid:'alice',deletedBy:'Alice',deletedAt:1,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:'old'}};
 const result=plan(input);assert.equal(result.ok,true,JSON.stringify(result));
 assert.deepEqual(Object.keys(result.patch).sort(),[path,edge].sort());
 const invalid=structuredClone(input);invalid.root.taskDeletionV1.old.recurrenceSeriesId='foreign';
 assert.equal(plan(invalid).ok,false);
});

test('new active recurrence mode editing preserves a legacy root or established leaf identity, counter and date',()=>{
 for(const variant of ['root','descendant','historical']){
  const descendant=variant!=='root';
  const input=fixture('daily',!descendant),root=input.root;
  let id='root';
  if(descendant){
   const parent=root.tasks.root;parent.status='完了';parent.nextRecurringTaskId='rec-root-2026-12-21';parent.recurrenceRule.generatedCount=1;
   id=parent.nextRecurringTaskId;
   root.tasks[id]={...parent,id,status:'Open',revision:1,recurringParentId:'root',operationId:id,nextRecurringTaskId:'',recurrenceRule:{...parent.recurrenceRule,occurrenceDate:'2026-12-21'}};
   rebuild(root);
   if(variant==='historical'){
    delete root.tasks.root;delete root.schedules.schedule;
    delete root.taskRefsV1.root.schedules;delete root.taskRefsV1.root.tasks.root;
    delete root.taskRefsV1[id].tasks.root;delete root.taskRefsV1[id];
    root.taskDeletionV1={root:{actorUid:'alice',deletedBy:'Alice',deletedAt:1,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:'root'}};
   }
  }
  const task=root.tasks[id];input.id=id;input.expectedRevision=task.revision;
  input.recurrence='weekly';input.recurrenceRule={...rule('weekly'),occurrenceDate:task.recurrenceRule.occurrenceDate,generatedCount:task.recurrenceRule.generatedCount};
  const before=structuredClone(input),result=plan(input);
  assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(input,before);
  assert.deepEqual(Object.keys(result.patch),[prefix+'tasks/'+id]);
  const next=result.patch[prefix+'tasks/'+id];
  assert.deepEqual(next.recurrenceRule,{...input.recurrenceRule,seriesId:task.recurrenceRule.seriesId});
  assert.equal(next.operationId,task.operationId);assert.equal(next.recurringParentId,task.recurringParentId);
  for(const changes of [{generatedCount:99},{occurrenceDate:'2026-12-01'},{seriesId:'foreign'}]){
   assert.equal(plan({...input,recurrenceRule:{...input.recurrenceRule,...changes}}).ok,false);
  }
 }
});
