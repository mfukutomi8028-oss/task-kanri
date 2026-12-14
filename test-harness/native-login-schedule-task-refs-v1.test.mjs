import test from 'node:test';
import assert from 'node:assert/strict';
import * as refs from '../security/native-login-schedule-task-refs-v1.mjs';

const fixture=()=>({meta:{users:['Alice']},tasks:{a:{id:'a',title:'Synthetic A'},b:{id:'b',title:'Synthetic B'}},schedules:{s1:{id:'s1',relatedTaskId:'a'},s2:{id:'s2',relatedTaskId:'a'},s3:{id:'s3',relatedTaskId:'b'},s4:{id:'s4',relatedTaskId:''}}});
const expected={a:{schedules:{s1:true,s2:true}},b:{schedules:{s3:true}}};
const plan=room=>refs.planInitialScheduleTaskRefs(room);
const verify=(before,staged)=>refs.verifyScheduleTaskRefsStage(before,staged);
const staged=before=>({...structuredClone(before),taskRefsV1:structuredClone(expected)});

test('initial schedule backlinks cover each linked schedule exactly once, without copying content',()=>{
 const room=fixture(),before=structuredClone(room);
 assert.deepEqual(plan(room),{status:'CLEAR',counts:{linkedSchedules:3,linkedTaskReferences:0,referencedTasks:2},issues:{},taskRefsV1:expected});
 assert.deepEqual(room,before);
});
test('initial schedule backlinks omit unlinked and empty collections',()=>{
 for(const room of [{meta:{users:['Alice']}},{meta:{users:['Alice']},tasks:{a:{id:'a'}},schedules:{s:{id:'s',relatedTaskId:''}}}]){
  assert.deepEqual(plan(room),{status:'CLEAR',counts:{linkedSchedules:0,linkedTaskReferences:0,referencedTasks:0},issues:{},taskRefsV1:{}});
  assert.equal(verify(room,structuredClone(room)).status,'MATCH');
  assert.equal(verify(room,{...room,taskRefsV1:{}}).status,'DIFFERENT');
 }
});
test('initial schedule backlinks reject missing, malformed, foreign-only and unsafe targets',()=>{
 for(const change of [r=>{delete r.schedules.s1.relatedTaskId;},r=>{r.schedules.s1.relatedTaskId=null;},r=>{r.schedules.s1.relatedTaskId='foreign';},r=>{r.schedules.s1.relatedTaskId='a/other';},r=>{r.schedules.s1.relatedTaskId='constructor';},r=>{r.schedules.s1.id='different';},r=>{r.tasks.a.id='different';},r=>{r.schedules=JSON.parse('{"__proto__":{"id":"__proto__","relatedTaskId":"a"}}');}]){
  const room=fixture();change(room);const result=plan(room);assert.equal(result.status,'REVIEW');assert.equal(Object.hasOwn(result,'taskRefsV1'),false);
 }
});
test('initial schedule backlinks refuse preinitialized index or deletion fence namespaces',()=>{
 for(const key of ['taskRefsV1','taskDeletionV1']){
  const room=fixture();room[key]={};const result=plan(room);assert.equal(result.status,'REVIEW');assert.equal(result.issues.initializedTaskPaths,1);assert.equal(Object.hasOwn(result,'taskRefsV1'),false);
 }
});
test('staged schedule backlinks require exact bidirectional correspondence',()=>{
 const before=fixture(),good=staged(before);assert.deepEqual(verify(before,good),{status:'MATCH',counts:{linkedSchedules:3,linkedTaskReferences:0,referencedTasks:2},issues:{}});
 for(const change of [r=>{delete r.taskRefsV1;},r=>{delete r.taskRefsV1.a.schedules.s2;},r=>{r.taskRefsV1.a.schedules.extra=true;},r=>{r.taskRefsV1.b.schedules.s1=true;},r=>{r.taskRefsV1.a.schedules.s1=false;},r=>{r.taskRefsV1.a.extra={};},r=>{r.taskRefsV1.c={schedules:{s1:true}};},r=>{r.taskDeletionV1={};}]){
  const room=staged(before);change(room);assert.equal(verify(before,room).status,'DIFFERENT');
 }
});
test('staged schedule backlinks never accept changed original records or disclose identifiers',()=>{
 const before=fixture(),room=staged(before);room.tasks.a.title='Sensitive marker';room.schedules.s1.relatedTaskId='b';
 const r=verify(before,room);assert.equal(r.status,'DIFFERENT');assert.deepEqual(r.issues,{taskContentChanged:1,scheduleContentChanged:1});assert.doesNotMatch(JSON.stringify(r),/Sensitive marker|s1|Synthetic A/);
});
test('initial schedule backlinks fail closed on incomplete collection shapes',()=>{
 for(const room of [null,{}, {meta:{users:['Alice']},tasks:[]},{meta:{users:['Alice']},schedules:null},{meta:{users:['Alice']},tasks:{a:null}}]){
  const r=plan(room);assert.notEqual(r.status,'CLEAR');assert.equal(Object.hasOwn(r,'taskRefsV1'),false);
 }
});
