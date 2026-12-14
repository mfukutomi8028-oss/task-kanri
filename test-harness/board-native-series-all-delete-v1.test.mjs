import test from 'node:test';
import assert from 'node:assert/strict';
import * as deletion from '../task-delete-v134.js';
import {planTaskReferenceIndex,verifyTaskReferenceIndex} from '../task-reference-index-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'},now=500;
const ids=['root','rec-root-2026-12-21','rec-root-2026-12-28'];
const [a,b,c]=ids;
function fixture(implicit=false){
 const row=(id,fields={})=>({id,title:'Same series',revision:2,recurrence:'weekly',recurrenceRule:{seriesId:a},nextRecurringTaskId:'',recurringParentId:'',knowledgeId:'',...fields});
 const tasks={[a]:row(a,{nextRecurringTaskId:b,knowledgeId:'guide',recurrenceRule:{seriesId:implicit?'':a}}),[b]:row(b,{recurringParentId:a,nextRecurringTaskId:c}),[c]:row(c,{recurringParentId:b}),keep:{id:'keep',revision:1,recurrence:'none'}};
 const root={tasks,schedules:{linked:{id:'linked',relatedTaskId:b,revision:4,title:'Keep schedule'},keep:{id:'keep',relatedTaskId:'keep',revision:1}},knowledge:{guide:{id:'guide',taskId:a,revision:3,title:'Guide'}},taskStarts:{[b]:{date:'2026-12-21',revision:2}},workflowSharedV1:null,taskRefsV1:null,taskRefsV1Meta:{version:1,complete:true,initialTaskCount:4,initialScheduleCount:2,initialLinkedSchedules:2,initialLinkedTaskReferences:7},taskDeletionV1:null,knowledgeDeletionV1:null};
 rebuild(root);return {root,scope,roomId:scope.roomId,now,confirmationBases:ids.map(id=>deletion.captureDeleteBaseFromRoot(id,root))};
}
function rebuild(root){const plan=planTaskReferenceIndex(root);assert.equal(plan.ok,true);root.taskRefsV1=plan.taskRefsV1;}
function expectedPatch(f){return {
 'tasks/root':null,'knowledge/guide':null,'knowledgeDeletionV1/guide':{knowledgeRevision:3,taskId:a,taskRevision:2,deletedBy:'Alice',deletedAt:now},
 'taskDeletionV1/root':{actorUid:'alice',deletedBy:'Alice',deletedAt:now,taskRevision:2,startRevision:0,knowledgeId:'guide',knowledgeRevision:3},
 ['taskRefsV1/'+a+'/tasks/'+a+'/recurrenceSeriesId']:null,
 ['taskRefsV1/'+b+'/tasks/'+a+'/nextRecurringTaskId']:null,
 ['tasks/'+b]:null,'schedules/linked':{...f.root.schedules.linked,relatedTaskId:'',revision:5,updatedBy:'Alice',updatedAt:now},
 ['taskRefsV1/'+b+'/schedules/linked']:null,['taskStarts/'+b]:null,
 ['taskDeletionV1/'+b]:{actorUid:'alice',deletedBy:'Alice',deletedAt:now,taskRevision:2,startRevision:2,knowledgeId:'',knowledgeRevision:0},
 ['taskRefsV1/'+a+'/tasks/'+b+'/recurrenceSeriesId']:null,['taskRefsV1/'+a+'/tasks/'+b+'/recurringParentId']:null,
 ['taskRefsV1/'+c+'/tasks/'+b+'/nextRecurringTaskId']:null,
 ['tasks/'+c]:null,['taskDeletionV1/'+c]:{actorUid:'alice',deletedBy:'Alice',deletedAt:now,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0},
 ['taskRefsV1/'+a+'/tasks/'+c+'/recurrenceSeriesId']:null,['taskRefsV1/'+b+'/tasks/'+c+'/recurringParentId']:null
};}
function apply(root,updates){
 const next=structuredClone(root);
 for(const [path,value] of Object.entries(updates)){
  const parts=path.split('/');let target=next;const parents=[];
  for(const part of parts.slice(0,-1)){parents.push([target,part]);target[part]??={};target=target[part];}
  if(value===null){delete target[parts.at(-1)];for(const [parent,key] of parents.reverse()){if(Object.keys(parent[key]).length===0)delete parent[key];else break;}}
  else target[parts.at(-1)]=value;
 }
 return next;
}
const plan=f=>deletion.prepareScopedSeriesDelete(f);
test('whole-series deletion removes only confirmed members and their edges, clears schedules and records receipts',()=>{
 for(const implicit of [false,true]){
  const f=fixture(implicit),before=structuredClone(f),result=plan(f);
  assert.deepEqual(result,{ok:true,requiresAtomicRulesCommit:true,updates:expectedPatch(f)});
  const after=apply(f.root,result.updates);
  assert.deepEqual(after.tasks,{keep:f.root.tasks.keep});assert.deepEqual(after.taskRefsV1,{keep:{schedules:{keep:true}}});
  assert.equal(verifyTaskReferenceIndex(after).ok,true);assert.deepEqual(f,before);
 }
});
test('whole-series deletion refuses any partial graph or outside duplicate',()=>{
 for(const selected of [[a],[b],[c],[a,b],[b,c]]){const f=fixture();f.confirmationBases=f.confirmationBases.filter(base=>selected.includes(base.id));assert.equal(plan(f).ok,false);}
 const f=fixture();f.root.tasks.keep.duplicateOf=b;rebuild(f.root);assert.equal(plan(f).ok,false);
});
test('whole-series deletion fails closed on changed content, dependency, revision, workflow, index or fences',()=>{
 for(const mutate of [f=>{f.root.tasks[b].title='Changed';},f=>{f.root.tasks[c].revision++;},f=>{f.root.schedules.linked.revision++;},f=>{f.root.knowledge.guide.title='Changed';},f=>{f.root.workflowSharedV1={active:{}};},f=>{f.root.taskRefsV1Meta.complete=false;},f=>{delete f.root.taskRefsV1[a].tasks[b];},f=>{f.root.taskDeletionV1={[a]:{taskRevision:2}};},f=>{f.root.knowledgeDeletionV1={guide:{knowledgeRevision:3}};},f=>{f.scope={...scope,role:'viewer'};},f=>{f.confirmationBases.push(f.confirmationBases[0]);}]){
  const f=fixture();mutate(f);const before=structuredClone(f),result=plan(f);assert.equal(result.ok,false);assert.equal(result.updates,undefined);assert.deepEqual(f,before);
 }
});
test('a single unused recurring root can be removed as a closed series, without creating a successor',()=>{
 const f=fixture();f.root.tasks={[a]:{...f.root.tasks[a],nextRecurringTaskId:'',knowledgeId:''},keep:f.root.tasks.keep};delete f.root.schedules.linked;f.root.knowledge=null;f.root.taskStarts=null;rebuild(f.root);f.confirmationBases=[deletion.captureDeleteBaseFromRoot(a,f.root)];
 const result=plan(f);assert.equal(result.ok,true);assert.deepEqual(result.updates,{'tasks/root':null,'taskDeletionV1/root':{actorUid:'alice',deletedBy:'Alice',deletedAt:now,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0},'taskRefsV1/root/tasks/root/recurrenceSeriesId':null});
});
