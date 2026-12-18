import test from 'node:test';
import assert from 'node:assert/strict';
import {captureRecurringDelete, planPartialRecurringDeleteReferenceProjection} from '../recurrence-series-v354.js';
import {planTaskReferenceIndex} from '../task-reference-index-v1.mjs';

const task=(id,extra={})=>({id,title:id,revision:2,status:'done',recurrence:'monthly',nextRecurringTaskId:'',recurringParentId:'',duplicateOf:'',knowledgeId:'',recurrenceRule:{seriesId:'a',occurrenceDate:'2026-12-01'},...extra});
const child='rec-a-2027-01-01',later='rec-a-2027-02-01';
function fixture(){
 const tasks={a:task('a',{nextRecurringTaskId:child}),[child]:task(child,{recurringParentId:'a',nextRecurringTaskId:later,recurrenceRule:{seriesId:'a',occurrenceDate:'2027-01-01'}}),[later]:task(later,{status:'todo',recurringParentId:child,recurrenceRule:{seriesId:'a',occurrenceDate:'2027-02-01'}}),other:task('other',{recurrence:'none',recurrenceRule:{seriesId:''}})};
 const schedules={s:{id:'s',revision:1,relatedTaskId:child},t:{id:'t',revision:1,relatedTaskId:'other'}};
 return {tasks,schedules,knowledge:{},taskDeletionV1:{},workflowSharedV1:{},taskRefsV1:planTaskReferenceIndex({tasks,schedules}).taskRefsV1};
}
const project=(root,id,scope,makeNextTask=()=>null,selection=captureRecurringDelete('task',root,id))=>planPartialRecurringDeleteReferenceProjection({root,selection,scope,makeNextTask});
const edge=(target,source,kind)=>({target,source,kind});

test('skip completed root preserves historical root and parent links, without recreating successor',()=>{
 const root=fixture(),before=structuredClone(root);
 const result=project(root,'a','one',()=>{throw Error('unexpected generation')});
 assert.equal(result.ok,true,JSON.stringify(result));
 assert.deepEqual(result.deletedIds,['a']);
 assert.equal(result.createdTaskId,'');
 assert.deepEqual(result.historicalReferences,[edge('a',child,'recurrenceSeriesId'),edge('a',child,'recurringParentId'),edge('a',later,'recurrenceSeriesId')]);
 assert.equal(result.liveTaskRefsV1.a,undefined);
 assert.deepEqual(result.liveTaskRefsV1.other,{schedules:{t:true}});
 assert.deepEqual(root,before);
});

test('following deletes only the suffix, retaining preceding next link as history',()=>{
 const root=fixture(),result=project(root,child,'following',()=>{throw Error('unexpected generation')});
 assert.equal(result.ok,true,JSON.stringify(result));
 assert.deepEqual(result.deletedIds,[child,later]);
 assert.deepEqual(result.historicalReferences,[edge(child,'a','nextRecurringTaskId')]);
 assert.deepEqual(result.liveTaskRefsV1,{a:{tasks:{a:{recurrenceSeriesId:true}}},other:{schedules:{t:true}}});
});

test('skip pending leaf projects one deterministic successor and preserves both directions of historical lineage',()=>{
 const root=fixture(),id='rec-a-2027-03-01';
 const makeNextTask=()=>({id,task:task(id,{status:'todo',recurringParentId:later,recurrenceRule:{seriesId:'a',occurrenceDate:'2027-03-01'}})});
 const result=project(root,later,'one',makeNextTask);
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.createdTaskId,id);
 assert.deepEqual(result.historicalReferences,[edge(later,id,'recurringParentId'),edge(later,child,'nextRecurringTaskId')].sort((a,b)=>a.source.localeCompare(b.source)));
 assert.equal(result.liveTaskRefsV1.a.tasks[id].recurrenceSeriesId,true);
 root.taskDeletionV1[id]={taskRevision:1};
 assert.equal(project(root,later,'one',makeNextTask).ok,false);
});

test('reject stale confirmation, missing inverse references, duplicate protection, workflow protection and forged successor',()=>{
 const root=fixture(),selection=captureRecurringDelete('task',root,child);
 root.tasks[child].revision++;
 assert.equal(project(root,child,'one',()=>null,selection).ok,false);
 const missing=fixture();delete missing.taskRefsV1.a.tasks[child];
 assert.equal(project(missing,child,'one').ok,false);
 const duplicate=fixture();duplicate.tasks.other.duplicateOf=child;
 duplicate.taskRefsV1=planTaskReferenceIndex(duplicate).taskRefsV1;
 assert.equal(project(duplicate,child,'one').ok,false);
 const workflow=fixture();workflow.workflowSharedV1.x={};
 assert.equal(project(workflow,child,'one').ok,false);
 const forged=fixture(),badId='rec-a-2027-03-01';
 assert.equal(project(forged,later,'one',()=>({id:badId,task:task(badId,{recurringParentId:'other',recurrenceRule:{seriesId:'a',occurrenceDate:'2027-03-01'}})})).ok,false);
});

const receipt=series=>({actorUid:'alice',deletedBy:'Alice',deletedAt:1,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:series});
function historicalFixture(){
 const root=fixture();const first=project(root,'a','one');
 assert.equal(first.ok,true,JSON.stringify(first));
 delete root.tasks.a;root.taskRefsV1=structuredClone(first.liveTaskRefsV1);
 for(const {target,source,kind} of first.historicalReferences){
  const group=root.taskRefsV1[target]??={tasks:{}};
  ((group.tasks??={})[source]??={})[kind]=true;
 }
 root.taskDeletionV1.a=receipt('a');return root;
}
test('new historical baseline supports later skip without reusing or changing deleted root identity',async()=>{
 const {verifyHistoricalTaskReferenceIndex}=await import('../task-reference-index-v1.mjs');
 const root=historicalFixture(),base=verifyHistoricalTaskReferenceIndex(root);
 assert.equal(base.ok,true,JSON.stringify(base));assert.equal(base.historicalReferences.length,3);
 const id='rec-a-2027-03-01';
 const result=planPartialRecurringDeleteReferenceProjection({root,selection:captureRecurringDelete('task',root,later),scope:'one',historicalBaseline:true,
  makeNextTask:()=>({id,task:task(id,{status:'todo',recurringParentId:later,recurrenceRule:{seriesId:'a',occurrenceDate:'2027-03-01'}})})});
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.createdTaskId,id);
 assert.ok(result.historicalReferences.some(e=>e.target==='a'&&e.source===id&&e.kind==='recurrenceSeriesId'));
 assert.ok(result.historicalReferences.some(e=>e.target===later&&e.source===id&&e.kind==='recurringParentId'));
 assert.equal(planTaskReferenceIndex(root).ok,false,'ordinary migration and writers remain strict');
});
test('new historical baseline rejects missing or mismatched receipts, omitted inverse links and hard links',async()=>{
 const {verifyHistoricalTaskReferenceIndex}=await import('../task-reference-index-v1.mjs');
 for(const mutate of [
  r=>delete r.taskDeletionV1.a,
  r=>r.taskDeletionV1.a.recurrenceSeriesId='other',
  r=>delete r.taskRefsV1.a.tasks[child].recurrenceSeriesId,
  r=>{r.tasks.other.duplicateOf='a';r.taskRefsV1.a.tasks.other={duplicateOf:true};},
  r=>{r.schedules.t.relatedTaskId='a';r.taskRefsV1.a.schedules={t:true};},
  r=>{r.tasks.a=task('a');}
 ]){
  const root=historicalFixture();mutate(root);assert.equal(verifyHistoricalTaskReferenceIndex(root).ok,false);
 }
});
