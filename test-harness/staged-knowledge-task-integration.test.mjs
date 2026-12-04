import test from 'node:test';
import assert from 'node:assert/strict';
import {planStagedTaskLifecycle as taskPlan} from '../security/staged-task-lifecycle.mjs';
import {planStagedKnowledgeLifecycle as knowledgePlan} from '../security/staged-knowledge-lifecycle.mjs';

const now=1796263200000;
const alice={uid:'alice',roomId:'room-integration',now};
const admin={uid:'admin',roomId:alice.roomId,now:now+100};
const values={title:'Guide',summary:'Summary',symptom:'Issue',action:'Fix',checkpoint:''};
function apply(plan,room,intent,actor){
 const original=structuredClone(room),result=plan(room,intent,actor);
 assert.deepEqual(room,original);
 assert.equal(result.action,'commit',result.reason);
 return result;
}

test('actual ordinary task planner interoperates with knowledge create edit unlink and retries',()=>{
 const base={access:{members:{alice:'editor',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},admin:{approved:true,displayName:'Admin'}}},shared:{tasks:{},knowledge:{},schedules:{existing:{title:'Keep'}}},personal:{alice:{todos:{existing:{title:'Keep private'}}}},operations:{}};
 const task=apply(taskPlan,base,{kind:'create',requestId:'task1',title:'Actual task',description:'Original'},alice);
 const taskKey=task.taskKey;
 assert.equal(task.room.shared.tasks[taskKey].revision,1);
 const started=apply(taskPlan,task.room,{kind:'status',requestId:'status1',taskKey,expectedRevision:1,status:'対応中',completedMemo:''},{...alice,now:now+1});
 const create={kind:'create',requestId:'knowledge1',taskKey,expectedTaskRevision:2,values};
 const created=apply(knowledgePlan,started.room,create,admin),knowledgeId=created.knowledgeId;
 const edit={kind:'edit',requestId:'edit1',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:1,values:{...values,action:'Revised'}};
 const changed=apply(knowledgePlan,created.room,edit,{...alice,now:now+200});
 const remove={kind:'unlink',requestId:'unlink1',taskKey,expectedTaskRevision:4,knowledgeId,expectedKnowledgeRevision:2};
 const ended=apply(knowledgePlan,changed.room,remove,{...admin,now:now+300});
 const r=ended.room,t=r.shared.tasks[taskKey];
 assert.equal(t.revision,5);assert.equal(t.status,'対応中');assert.equal(t.title,'Actual task');assert.equal(t.description,'Original');
 assert.equal(t.knowledgeId,'');assert.equal(Object.hasOwn(r.shared.knowledge,knowledgeId),false);
 assert.deepEqual(t.history.slice(0,2),started.room.shared.tasks[taskKey].history);
 assert.deepEqual(r.operations.taskLifecycleWrites,started.room.operations.taskLifecycleWrites);
 assert.deepEqual(r.shared.schedules,base.shared.schedules);assert.deepEqual(r.personal,base.personal);
 assert.deepEqual(knowledgePlan(r,create,admin),{action:'replayed',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:1});
 assert.deepEqual(knowledgePlan(r,edit,alice),{action:'replayed',taskKey,taskRevision:4,knowledgeId,knowledgeRevision:2});
 assert.deepEqual(knowledgePlan(r,remove,admin),{action:'replayed',taskKey,taskRevision:5,knowledgeId,knowledgeRevision:3});
 // Existing task-deletion protection must not be weakened by knowledge changes.
 for(const room of [created.room,r]){
  const before=structuredClone(room),revision=room.shared.tasks[taskKey].revision;
  const result=taskPlan(room,{kind:'delete',requestId:'delete1',taskKey,expectedRevision:revision},alice);
  assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);assert.deepEqual(room,before);
 }
});
