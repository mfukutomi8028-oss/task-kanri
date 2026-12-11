import test from 'node:test';
import assert from 'node:assert/strict';
import * as todo from '../todo-sync-v136.js';

const source={id:'todo-a',owner:'Alice',text:'Repair',memo:'Keep',completed:false,completedAt:0,order:-1024,revision:3,createdAt:10,updatedAt:20,legacyExtra:'preserve'};
const context={todoId:'todo-a',owner:'Alice',baseRevision:3};
const task={id:'task-a',title:'Repair',description:'Keep',createdBy:'Alice',updatedBy:'Alice',history:[{text:'Created'}]};
function plan(args={}){
  assert.equal(typeof todo.planTodoPromotionRecords,'function');
  return todo.planTodoPromotionRecords({source,context,task,existingTask:null,now:100,...args});
}
test('promotion builds both records with the existing fields, revision and completion semantics without mutating inputs',()=>{
  const input=structuredClone(source),taskInput=structuredClone(task);
  const result=plan({source:input,task:taskInput});
  assert.deepEqual(result,{task:{...task,revision:1},todo:{...source,completed:true,completedAt:100,updatedAt:100,revision:4}});
  assert.deepEqual(input,source);assert.deepEqual(taskInput,task);
});
test('missing source, different owner, stale revision and reused task ID abort the pair',()=>{
  for(const args of [{source:null},{source:{...source,id:'todo-b'}},{source:{...source,owner:'Bob'}},{source:{...source,revision:4}},{existingTask:{id:'task-a',revision:1}}])assert.throws(()=>plan(args),/conflict/);
});
test('invalid task ID or clock cannot produce a write plan',()=>{
  for(const args of [{task:{...task,id:'../other'}},{task:null},{now:NaN},{now:0}])assert.throws(()=>plan(args),/conflict/);
});
