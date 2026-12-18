import test from 'node:test';
import assert from 'node:assert/strict';
import {planInitialTaskRecurrenceHistory,verifyTaskRecurrenceHistoryStage} from '../security/native-login-task-recurrence-history-v1.mjs';

const source=()=>({meta:{users:['Synthetic']},tasks:{plain:{id:'plain',title:'Synthetic title'},root:{id:'root',recurrence:'weekly',recurrenceRule:{seriesId:'root',generatedCount:0},nextRecurringTaskId:'child'},child:{id:'child',recurringParentId:'root',recurrenceRule:{seriesId:'root'}}},schedules:{linked:{id:'linked',relatedTaskId:'plain'}}});
const expected={version:1,complete:false,partialDeleteGuardComplete:true,protected:{child:true,plain:true,root:true}};
function stagedRoom(before){return {...structuredClone(before),taskRecurrenceHistoryV1:structuredClone(expected)};}

test('initial recurrence history protects every pre-cutover task including ambiguous ordinary tasks',()=>{
 const before=source(),copy=structuredClone(before),result=planInitialTaskRecurrenceHistory(before);
 assert.deepEqual(result,{status:'CLEAR',counts:{initialTasks:3,protectedTasks:3},issues:{},activationReady:false,taskRecurrenceHistoryV1:expected});
 assert.deepEqual(before,copy);
});
test('initial recurrence history never marks an empty source as activation ready',()=>{
 const result=planInitialTaskRecurrenceHistory({meta:{users:['Synthetic']}});
 assert.deepEqual(result.taskRecurrenceHistoryV1,{version:1,complete:false,partialDeleteGuardComplete:true});
 assert.deepEqual(result.counts,{initialTasks:0,protectedTasks:0});assert.equal(result.activationReady,false);
});
test('initial recurrence history refuses preinitialized metadata and deletion receipts',()=>{
 for(const key of ['taskRecurrenceHistoryV1','taskRefsV1','taskRefsV1Meta','taskDeletionV1']){
  const before=source();before[key]={};const result=planInitialTaskRecurrenceHistory(before);
  assert.equal(result.status,'REVIEW');assert.equal(result.activationReady,false);assert.equal(Object.hasOwn(result,'taskRecurrenceHistoryV1'),false);
 }
});
test('initial recurrence history refuses invalid task IDs, missing targets and invalid room exports',()=>{
 for(const before of [null,{}, {meta:{users:[]},tasks:[]}, {...source(),tasks:{'bad/id':{id:'bad/id'}}}, {...source(),schedules:{linked:{id:'linked',relatedTaskId:'missing'}}}]){
  const result=planInitialTaskRecurrenceHistory(before);assert.notEqual(result.status,'CLEAR');assert.equal(result.activationReady,false);assert.equal(Object.hasOwn(result,'taskRecurrenceHistoryV1'),false);
 }
});
test('initial recurrence history stage compares exact protective metadata without exposing IDs',()=>{
 const before=source(),staged=stagedRoom(before),copy=structuredClone(staged);
 const result=verifyTaskRecurrenceHistoryStage(before,staged);
 assert.deepEqual(result,{status:'MATCH',counts:{initialTasks:3,protectedTasks:3},issues:{},activationReady:false});
 assert.deepEqual(staged,copy);assert.doesNotMatch(JSON.stringify(result),/Synthetic|plain|child|root/);
 for(const mutate of [r=>delete r.taskRecurrenceHistoryV1,r=>{r.taskRecurrenceHistoryV1.complete=true;},r=>{r.taskRecurrenceHistoryV1.version=2;},r=>delete r.taskRecurrenceHistoryV1.protected.plain,r=>{r.taskRecurrenceHistoryV1.protected.root=false;},r=>{r.taskRecurrenceHistoryV1.protected.extra=true;},r=>{r.taskRecurrenceHistoryV1.eligible={plain:true};}]){
  const changed=stagedRoom(before);mutate(changed);const bad=verifyTaskRecurrenceHistoryStage(before,changed);
  assert.equal(bad.status,'DIFFERENT');assert.equal(bad.issues.historyMismatch,1);assert.equal(bad.activationReady,false);
 }
});
test('initial recurrence history stage refuses changed tasks or schedules even when metadata matches',()=>{
 const before=source();for(const [change,key] of [[r=>{r.tasks.plain.title='changed';},'taskContentChanged'],[r=>{r.schedules.linked.relatedTaskId='root';},'scheduleContentChanged']]){
  const staged=stagedRoom(before);change(staged);const result=verifyTaskRecurrenceHistoryStage(before,staged);assert.equal(result.status,'DIFFERENT');assert.equal(result.issues[key],1);
 }
});

test('new duplicate guard protects both endpoints and rejects omitted or forged staged guard',()=>{
 const before=source();before.tasks.copy={id:'copy',duplicateOf:'plain'};
 const result=planInitialTaskRecurrenceHistory(before);
 assert.equal(result.status,'CLEAR');
 assert.deepEqual(result.taskRecurrenceHistoryV1.partialDeleteProtected,{copy:true,plain:true});
 assert.equal(result.taskRecurrenceHistoryV1.partialDeleteGuardComplete,true);
 assert.equal(result.activationReady,false);
 const staged={...structuredClone(before),taskRecurrenceHistoryV1:structuredClone(result.taskRecurrenceHistoryV1)};
 assert.equal(verifyTaskRecurrenceHistoryStage(before,staged).status,'MATCH');
 for(const change of [r=>delete r.partialDeleteGuardComplete,r=>delete r.partialDeleteProtected.plain,r=>{r.partialDeleteProtected.root=true;}]){
  const changed=structuredClone(staged);change(changed.taskRecurrenceHistoryV1);
  assert.equal(verifyTaskRecurrenceHistoryStage(before,changed).status,'DIFFERENT');
 }
});

test('new partial guard includes both endpoints of a noncanonical recurrence link',()=>{
 const before=source();before.tasks.plain.recurringParentId='child';
 const result=planInitialTaskRecurrenceHistory(before);
 assert.equal(result.status,'CLEAR');
 assert.deepEqual(result.taskRecurrenceHistoryV1.partialDeleteProtected,{child:true,plain:true});
 assert.equal(result.taskRecurrenceHistoryV1.partialDeleteGuardComplete,true);
});
