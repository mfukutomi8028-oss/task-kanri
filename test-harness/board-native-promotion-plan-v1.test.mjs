import test from 'node:test';
import assert from 'node:assert/strict';
import * as protocol from '../todo-sync-v136.js';

const scope = {status:'bound',roomId:'room-a',uid:'alice-uid',displayName:'Alice',role:'editor'};
const source = {id:'todo-a',owner:'Alice',text:'Private title',memo:'Private memo',completed:false,completedAt:0,order:10,revision:4,createdAt:100,updatedAt:110};
const context = {todoId:'todo-a',owner:'Alice',baseRevision:4,taskId:'task-new'};
const task = {id:'task-new',title:'Approved shared title',description:'Approved shared description',assignee:'Alice',status:'Open',category:'IT',priority:'\u4e2d',revision:0,createdBy:'Alice',updatedBy:'Alice',createdAt:120,updatedAt:120,checklist:[{text:'Check',done:false}],history:[]};
const args = overrides=>({scope,roomId:'room-a',source,context,task,existingTask:null,now:150,...overrides});
const plan = overrides=>protocol.planScopedTodoPromotion(args(overrides));
const taskPath='rooms/room-a/tasks/task-new';
const todoPath='boardPrivateV1/room-a/alice-uid/todos/todo-a';
const receiptPath='boardPrivateV1/room-a/alice-uid/todoPromotions/todo-a/4';

test('one detached atomic patch contains a shared new task, owner todo and private receipt',()=>{
  const result=plan();
  assert.deepEqual(result,{patch:{[taskPath]:{...task,revision:1},[todoPath]:{...source,ownerUid:'alice-uid',completed:true,completedAt:150,updatedAt:150,revision:5},[receiptPath]:{taskId:'task-new',sourceRevision:4,completedRevision:5,committedAt:150}},affectedPaths:[taskPath,todoPath,receiptPath]});
  const shared=JSON.stringify(result.patch[taskPath]);
  assert.ok(!shared.includes('Private title')&&!shared.includes('Private memo')&&!shared.includes('todo-a')&&!shared.includes('alice-uid'));
  assert.equal(source.completed,false);assert.equal(task.revision,0);
});
test('the receipt key binds the exact source revision independently of the chosen task ID',()=>{
  const result=plan({context:{...context,taskId:'second-task'},task:{...task,id:'second-task'}});
  assert.deepEqual(result.patch[receiptPath],{taskId:'second-task',sourceRevision:4,completedRevision:5,committedAt:150});
  assert.equal(Object.keys(result.patch).length,3);
});
test('viewer, retired scope, wrong room and wrong owner are rejected',()=>{
  for(const overrides of [{scope:{...scope,role:'viewer'}},{scope:{...scope,status:'retired'}},{roomId:'room-b'},{scope:{...scope,displayName:'Bob'}},{source:{...source,owner:'Bob'}},{source:{...source,ownerUid:'bob-uid'}}])assert.throws(()=>plan(overrides),/conflict|permission-denied/);
});
test('stale, deleted, completed, nonnumeric or unmigrated source revisions are rejected',()=>{
  for(const overrides of [{source:null},{source:{...source,completed:true}},{source:{...source,revision:5}},{source:{...source,revision:'4'}},{context:{...context,baseRevision:'4'}},{source:{...source,revision:0},context:{...context,baseRevision:0}},{source:{...source,revision:Number.MAX_SAFE_INTEGER},context:{...context,baseRevision:Number.MAX_SAFE_INTEGER}}])assert.throws(()=>plan(overrides),/conflict/);
});
test('existing task, changed task identity and impersonating author are rejected',()=>{
  for(const overrides of [{existingTask:{id:'task-new'}},{task:{...task,id:'different'}},{task:{...task,revision:1}},{task:{...task,createdBy:'Bob'}},{task:{...task,updatedBy:'Bob'}},{task:{...task,title:''}},{task:{...task,todoId:'todo-a'}},{task:{...task,ownerUid:'alice-uid'}}])assert.throws(()=>plan(overrides),/conflict/);
});
test('forged path segments and invalid timestamp cannot produce an atomic patch',()=>{
  for(const overrides of [{scope:{...scope,uid:'../bob'}},{scope:{...scope,roomId:'room/a'},roomId:'room/a'},{source:{...source,id:'__proto__'},context:{...context,todoId:'__proto__'}},{task:{...task,id:'task/bad'},context:{...context,taskId:'task/bad'}},{now:0},{now:1.5}])assert.throws(()=>plan(overrides),/conflict/);
});
test('private source must preserve its canonical contents instead of silently truncating',()=>{
  for(const changes of [{text:'  padded  '},{text:'x'.repeat(101)},{memo:'x'.repeat(1001)},{createdAt:-1},{order:Infinity},{completedAt:1},{secret:'unknown'}])assert.throws(()=>plan({source:{...source,...changes}}),/conflict/);
});
test('planned task nested values are detached and malformed JSON values rejected',()=>{
  const draft={...task,checklist:[{text:'Before',done:false}]};
  const result=plan({task:draft});draft.checklist[0].text='Later';assert.equal(result.patch[taskPath].checklist[0].text,'Before');
  for(const value of [undefined,Infinity,()=>{},1n])assert.throws(()=>plan({task:{...task,checklist:[{text:value}]}}),/conflict/);
});
