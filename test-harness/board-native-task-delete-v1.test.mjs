import test from 'node:test';
import assert from 'node:assert/strict';
import * as protocol from '../task-delete-v134.js';

const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
const meta={version:1,complete:true,initialTaskCount:2,initialScheduleCount:2,initialLinkedSchedules:2,initialLinkedTaskReferences:0};
const task=(id,extra={})=>({id,title:'Task '+id,revision:2,recurrence:'none',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',duplicateOf:'',...extra});
const schedule=(id,relatedTaskId)=>({id,title:'Schedule '+id,relatedTaskId,revision:3,startAt:'2026-12-14T01:00:00.000Z',endAt:'2026-12-14T02:00:00.000Z'});
function fixture(){
 return {
  tasks:{a:task('a',{knowledgeId:'k'}),b:task('b')},
  schedules:{s:schedule('s','a'),t:schedule('t','b')},
  knowledge:{k:{id:'k',taskId:'a',revision:1,title:'Knowledge'}},
  taskStarts:{a:{date:'2026-12-01',revision:1}},
  workflowSharedV1:{},
  taskRefsV1:{a:{schedules:{s:true}},b:{schedules:{t:true}}},
  taskRefsV1Meta:{...meta},
  taskDeletionV1:{},
  knowledgeDeletionV1:{}
 };
}
function capture(root=fixture(),id='a',overrides={}){
 assert.equal(typeof protocol.captureScopedDeleteBase,'function');
 return protocol.captureScopedDeleteBase({scope,roomId:'room-a',id,root,...overrides});
}
function plan(root,base,overrides={}){
 assert.equal(typeof protocol.prepareScopedDelete,'function');
 return protocol.prepareScopedDelete({scope,roomId:'room-a',root,base,now:500,...overrides});
}
function confirmed(root,id='a'){const result=capture(root,id);assert.equal(result.ok,true,JSON.stringify(result));return result.base;}

test('one atomic plan removes only the confirmed task and its indexed schedule, knowledge and start links',()=>{
 const root=fixture(),before=structuredClone(root),result=plan(root,confirmed(root));
 assert.equal(result.ok,true);assert.equal(result.requiresAtomicRulesCommit,true);
 assert.deepEqual(result.updates,{
  'tasks/a':null,
  'schedules/s':{...root.schedules.s,relatedTaskId:'',revision:4,updatedAt:500,updatedBy:'Alice'},
  'knowledge/k':null,
  'taskRefsV1/a/schedules/s':null,
  'taskStarts/a':null,
  'taskDeletionV1/a':{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:1,knowledgeId:'k',knowledgeRevision:1},
  'knowledgeDeletionV1/k':{knowledgeRevision:1,taskId:'a',taskRevision:2,deletedBy:'Alice',deletedAt:500}
 });
 assert.deepEqual(root,before);
});
test('incomplete or fabricated reference indexes and missing completeness metadata fail closed',()=>{
 for(const change of [r=>{delete r.taskRefsV1;},r=>{delete r.taskRefsV1.a.schedules.s;},r=>{r.taskRefsV1.a.schedules.extra=true;},r=>{r.taskRefsV1Meta.complete=false;},r=>{delete r.taskRefsV1Meta;}]){
  const root=fixture();change(root);assert.equal(capture(root).ok,false);
 }
});
test('incoming recurrence, next-task and duplicate references protect the target task',()=>{
 for(const [field,reason] of [['recurringParentId','series-protected'],['nextRecurringTaskId','series-protected'],['duplicateOf','duplicate-protected']]){
  const root=fixture();root.tasks.b[field]='a';Object.assign(root.taskRefsV1.a,field==='duplicateOf'?{duplicates:{b:true}}:{tasks:{b:{[field]:true}}});
  assert.equal(capture(root).reason,reason);
 }
 const recurring=fixture();recurring.tasks.a.recurrence='weekly';recurring.taskRefsV1.a.tasks={a:{recurrenceSeriesId:true}};
 assert.equal(capture(recurring).reason,'series-protected');
 const duplicate=fixture();duplicate.tasks.a.duplicateOf='b';duplicate.taskRefsV1.b.duplicates={a:true};
 assert.equal(capture(duplicate).reason,'duplicate-protected');
});
test('any workflow graph, archive or duplicate metadata remains outside the core deletion contract',()=>{
 for(const workflow of [{relations:{a:{b:true}}},{dependencies:{b:{a:true}}},{archives:{b:{archivedAt:1,archivedBy:'Alice',reason:'manual'}}},{duplicates:{b:{targetId:'a'}}}]){
  const root=fixture();root.workflowSharedV1=workflow;assert.equal(capture(root).reason,'workflow-protected');
 }
});
test('knowledge ownership, deletion fences and malformed related records are protected',()=>{
 for(const change of [r=>{r.knowledge.k.taskId='b';},r=>{r.tasks.a.knowledgeId='missing';},r=>{r.knowledge.extra={id:'extra',taskId:'a',revision:1};},r=>{r.knowledgeDeletionV1.k={deletedAt:1};},r=>{r.taskDeletionV1.a={deletedAt:1};},r=>{r.schedules.s.revision=Number.MAX_SAFE_INTEGER;},r=>{r.taskStarts.a.revision=0;}]){
  const root=fixture();change(root);assert.equal(capture(root).ok,false);
 }
});
test('confirmation detects changes to task, related schedule, knowledge, start and index metadata',()=>{
 const root=fixture(),base=confirmed(root);
 for(const change of [r=>{r.tasks.a.revision++;},r=>{r.schedules.s.title='Changed';},r=>{r.knowledge.k.revision++;},r=>{r.taskStarts.a.date='2026-12-02';},r=>{r.taskRefsV1.a.schedules.s=false;},r=>{r.taskRefsV1Meta.initialTaskCount++;}]){
  const changed=structuredClone(root);change(changed);assert.equal(plan(changed,base).ok,false);
 }
});
test('unrelated task and schedule changes do not expand the deletion update set',()=>{
 const root=fixture(),base=confirmed(root);root.tasks.b.title='New title';root.schedules.t.revision++;
 const result=plan(root,base);assert.equal(result.ok,true);
 assert.equal(Object.hasOwn(result.updates,'tasks/b'),false);assert.equal(Object.hasOwn(result.updates,'schedules/t'),false);
});
test('a task without optional links can be deleted but still receives an immutable deletion fence',()=>{
 const root=fixture();root.tasks.c=task('c',{revision:1});const base=confirmed(root,'c');
 const result=plan(root,base);assert.equal(result.ok,true);
 assert.deepEqual(result.updates,{'tasks/c':null,'taskDeletionV1/c':{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:1,startRevision:0,knowledgeId:'',knowledgeRevision:0}});
});
test('scope, room, role and confirmation are bound to the same authorized actor',()=>{
 const root=fixture(),base=confirmed(root);
 for(const patch of [{scope:{...scope,role:'viewer'}},{scope:{...scope,uid:'bob'}},{scope:{...scope,status:'retired'}},{roomId:'room-b'},{base:{...base,id:'b'}},{now:0}]){
  assert.equal(plan(root,base,patch).ok,false);
 }
});
test('partial, private-bearing or extra collection projections are rejected',()=>{
 for(const change of [r=>{delete r.taskStarts;},r=>{r.boardPrivateV1={uidA:{}};},r=>{r.taskRefsV1Meta.extra=true;}]){
  const root=fixture();change(root);assert.equal(capture(root).ok,false);
 }
});
