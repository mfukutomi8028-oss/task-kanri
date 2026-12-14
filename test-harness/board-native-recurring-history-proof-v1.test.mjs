import test from 'node:test';
import assert from 'node:assert/strict';
import * as recurring from '../board-recurring-task-v1.mjs';
import {planInitialTaskRecurrenceHistory} from '../security/native-login-task-recurrence-history-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const id='native-task-v1-0123456789abcdef0123456789abcdef',prefix='rooms/room-a/';
const proof=prefix+'taskRecurrenceHistoryV1/nativeRoots/'+id;
const taskPath=prefix+'tasks/'+id,edge=prefix+'taskRefsV1/'+id+'/tasks/'+id+'/recurrenceSeriesId';
function root(mode='none',implicit=false,taskId=id){
 return {id:taskId,title:'Synthetic task',status:'Open',revision:1,createdBy:'Alice',updatedBy:'Alice',createdAt:10,updatedAt:10,completedAt:0,recurrence:mode,recurringParentId:'',nextRecurringTaskId:'',operationId:'',knowledgeId:'',dueDate:mode==='none'?'':'2026-12-14',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:14,anchorDate:mode==='none'?'':'2026-12-14',occurrenceDate:mode==='none'?'':'2026-12-14',seriesId:mode==='none'||implicit?'':taskId,endMode:'count',count:4,endDate:'',generatedCount:0}};
}
function create(task,extra={}){return recurring.planFormalNativeRootCreation({scope,roomId:scope.roomId,task,...extra});}
function completion(parent){
 const series=parent.recurrenceRule.seriesId||parent.id,childId='rec-'+series+'-2026-12-21';
 const completedParent={...structuredClone(parent),revision:parent.revision+1,status:'\u5b8c\u4e86',completedAt:20,updatedAt:20,nextRecurringTaskId:childId,recurrenceRule:{...parent.recurrenceRule,generatedCount:parent.recurrenceRule.generatedCount+1}};
 const child={...structuredClone(completedParent),id:childId,revision:1,status:'Open',completedAt:0,createdAt:20,recurringParentId:parent.id,nextRecurringTaskId:'',operationId:childId,dueDate:'2026-12-21',recurrenceRule:{...completedParent.recurrenceRule,seriesId:series,occurrenceDate:'2026-12-21'}};
 return {scope,roomId:scope.roomId,currentParent:parent,completedParent,child};
}
test('native root creation atomically includes an unused proof and the exact task record',()=>{
 const task=root(),before=structuredClone(task),result=create(task);
 assert.deepEqual(result,{ok:true,patch:{[taskPath]:task,[proof]:'unused'}});assert.deepEqual(task,before);
 assert.notEqual(result.patch[taskPath],task);
});
test('native recurring root creation includes the exact self edge for explicit or implicit identity',()=>{
 for(const implicit of [false,true]){const task=root('weekly',implicit);assert.deepEqual(create(task),{ok:true,patch:{[taskPath]:task,[proof]:'unused',[edge]:true}});}
});
test('native proof creation refuses old identities, malformed IDs, prior links and forged history',()=>{
 for(const mutate of [t=>{t.id='legacy';},t=>{t.id='native-task-v1-invalid';},t=>{t.revision=2;},t=>{t.recurringParentId='parent';},t=>{t.nextRecurringTaskId='child';},t=>{t.operationId='old';},t=>{t.duplicateOf='old';},t=>{t.recurrenceRule.generatedCount=1;},t=>{t.recurrenceRule.seriesId='foreign';},t=>{t.createdBy='Bob';},t=>{t.recurrence='unknown';}]){
  const task=root();mutate(task);const result=create(task);assert.equal(result.ok,false);assert.equal(result.patch,undefined);
 }
 const task=root();assert.equal(create(task,{scope:{...scope,role:'viewer'}}).ok,false);assert.equal(create(task,{roomId:'other'}).ok,false);
});
test('native root first successor includes the monotonic generated proof in the same patch',()=>{
 for(const implicit of [false,true]){const intent=completion(root('weekly',implicit)),before=structuredClone(intent),result=recurring.planFormalRecurringCompletion(intent);
  assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.patch[proof],'generated');assert.equal(Object.keys(result.patch).length,6);assert.equal(result.patch[taskPath].recurrenceRule.seriesId,implicit?'':id);assert.deepEqual(intent,before);
 }
});
test('native root proof is not written by legacy or later descendant generation',()=>{
 const legacy=recurring.planFormalRecurringCompletion(completion(root('weekly',false,'legacy')));assert.equal(legacy.ok,true);assert.equal(Object.keys(legacy.patch).length,5);assert.equal(Object.hasOwn(legacy.patch,proof),false);
 const first=completion(root('weekly'));const descendant=first.child;const second=completion(descendant);const secondId='rec-'+id+'-2026-12-28';second.completedParent.nextRecurringTaskId=secondId;Object.assign(second.child,{id:secondId,operationId:secondId,dueDate:'2026-12-28'});second.child.recurrenceRule.occurrenceDate='2026-12-28';
 const result=recurring.planFormalRecurringCompletion(second);assert.equal(result.ok,true,JSON.stringify(result));assert.equal(Object.hasOwn(result.patch,proof),false);
});
test('native history reservation refuses pre-cutover tasks in the new root or successor namespace',()=>{
 for(const taskId of [id,'native-task-v1-invalid','rec-'+id+'-2026-12-21']){const result=planInitialTaskRecurrenceHistory({meta:{users:['Synthetic']},tasks:{[taskId]:{id:taskId}}});assert.equal(result.status,'REVIEW');assert.equal(result.issues.reservedNativeTaskIds,1);assert.equal(Object.hasOwn(result,'taskRecurrenceHistoryV1'),false);}
});
