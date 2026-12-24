import test from 'node:test';
import assert from 'node:assert/strict';
import * as refs from '../security/native-login-schedule-task-refs-v1.mjs';

const fixture=()=>({meta:{users:['Alice']},tasks:{a:{id:'a',title:'Synthetic A'},b:{id:'b',title:'Synthetic B'}},schedules:{s1:{id:'s1',relatedTaskId:'a'},s2:{id:'s2',relatedTaskId:'a'},s3:{id:'s3',relatedTaskId:'b'},s4:{id:'s4',relatedTaskId:''}}});
const expected={a:{schedules:{s1:true,s2:true}},b:{schedules:{s3:true}}};
const meta=(taskCount,scheduleCount,linkedSchedules,linkedTaskReferences=0)=>({version:1,complete:true,initialTaskCount:taskCount,initialScheduleCount:scheduleCount,initialLinkedSchedules:linkedSchedules,initialLinkedTaskReferences:linkedTaskReferences});
const plan=room=>refs.planInitialScheduleTaskRefs(room);
const verify=(before,staged)=>refs.verifyScheduleTaskRefsStage(before,staged);
const staged=before=>({...structuredClone(before),taskRefsV1:structuredClone(expected),taskRefsV1Meta:meta(2,4,3)});

test('initial reference index covers every linked schedule and emits immutable completeness metadata',()=>{
 const room=fixture(),before=structuredClone(room),result=plan(room);
 assert.deepEqual(result,{status:'CLEAR',counts:{linkedSchedules:3,linkedTaskReferences:0,referencedTasks:2,deletedTaskReceipts:0},issues:{},taskRefsV1:expected,taskRefsV1Meta:meta(2,4,3),taskDeletionV1:{}});
 assert.deepEqual(room,before);
});
test('zero-reference rooms still receive a completeness marker without an empty RTDB index',()=>{
 for(const room of [{meta:{users:['Alice']}},{meta:{users:['Alice']},tasks:{a:{id:'a'}},schedules:{s:{id:'s',relatedTaskId:''}}}]){
  const result=plan(room);
  assert.deepEqual(result.counts,{linkedSchedules:0,linkedTaskReferences:0,referencedTasks:0,deletedTaskReceipts:0});
  assert.deepEqual(result.taskRefsV1,{});assert.equal(result.taskRefsV1Meta.complete,true);
  assert.equal(verify(room,{...structuredClone(room),taskRefsV1Meta:result.taskRefsV1Meta}).status,'MATCH');
  assert.equal(verify(room,{...room,taskRefsV1:{},taskRefsV1Meta:result.taskRefsV1Meta}).status,'DIFFERENT');
  assert.equal(verify(room,structuredClone(room)).status,'DIFFERENT');
 }
});
test('initial reference index rejects missing, malformed, foreign-only and unsafe targets',()=>{
 for(const change of [r=>{delete r.schedules.s1.relatedTaskId;},r=>{r.schedules.s1.relatedTaskId=null;},r=>{r.schedules.s1.relatedTaskId='foreign';},r=>{r.schedules.s1.relatedTaskId='a/other';},r=>{r.schedules.s1.relatedTaskId='constructor';},r=>{r.schedules.s1.id='different';},r=>{r.tasks.a.id='different';},r=>{r.schedules=JSON.parse('{"__proto__":{"id":"__proto__","relatedTaskId":"a"}}');}]){
  const room=fixture();change(room);const result=plan(room);assert.equal(result.status,'REVIEW');assert.equal(Object.hasOwn(result,'taskRefsV1'),false);assert.equal(Object.hasOwn(result,'taskRefsV1Meta'),false);
 }
});
test('initial reference index refuses preinitialized index, metadata or deletion-fence namespaces',()=>{
 for(const key of ['taskRefsV1','taskRefsV1Meta','taskDeletionV1']){
  const room=fixture();room[key]={};const result=plan(room);assert.equal(result.status,'REVIEW');assert.equal(result.issues.initializedTaskPaths,1);assert.equal(Object.hasOwn(result,'taskRefsV1'),false);
 }
});
test('staged index and completeness metadata require exact correspondence',()=>{
 const before=fixture(),good=staged(before);
 assert.deepEqual(verify(before,good),{status:'MATCH',counts:{linkedSchedules:3,linkedTaskReferences:0,referencedTasks:2,deletedTaskReceipts:0},issues:{}});
 for(const change of [r=>{delete r.taskRefsV1;},r=>{delete r.taskRefsV1.a.schedules.s2;},r=>{r.taskRefsV1.a.schedules.extra=true;},r=>{r.taskRefsV1.b.schedules.s1=true;},r=>{r.taskRefsV1.a.schedules.s1=false;},r=>{r.taskRefsV1.a.extra={};},r=>{r.taskRefsV1.c={schedules:{s1:true}};},r=>{r.taskDeletionV1={};},r=>{r.taskRefsV1Meta.complete=false;},r=>{r.taskRefsV1Meta.initialTaskCount++;}]){
  const room=staged(before);change(room);assert.equal(verify(before,room).status,'DIFFERENT');
 }
});
test('staged index never accepts changed original records or discloses identifiers',()=>{
 const before=fixture(),room=staged(before);room.tasks.a.title='Sensitive marker';room.schedules.s1.relatedTaskId='b';
 const result=verify(before,room);assert.equal(result.status,'DIFFERENT');assert.deepEqual(result.issues,{taskContentChanged:1,scheduleContentChanged:1});assert.doesNotMatch(JSON.stringify(result),/Sensitive marker|s1|Synthetic A/);
});
test('initial index fails closed on incomplete collection shapes',()=>{
 for(const room of [null,{}, {meta:{users:['Alice']},tasks:[]},{meta:{users:['Alice']},schedules:null},{meta:{users:['Alice']},tasks:{a:null}}]){
  const result=plan(room);assert.notEqual(result.status,'CLEAR');assert.equal(Object.hasOwn(result,'taskRefsV1'),false);
 }
});
