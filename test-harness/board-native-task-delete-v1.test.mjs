import test from 'node:test';
import assert from 'node:assert/strict';
import * as protocol from '../task-delete-v134.js';
const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
function fixture(){
  return {tasks:{a:{id:'a',title:'A',revision:2,recurrence:'none',knowledgeId:'k'},b:{id:'b',title:'B',revision:1},c:{id:'c',title:'C',revision:1}},schedules:{s:{id:'s',relatedTaskId:'a',revision:3,title:'Keep schedule'},t:{id:'t',relatedTaskId:'b',revision:1}},knowledge:{k:{id:'k',taskId:'a',revision:1},l:{id:'l',taskId:'b',revision:1}},taskStarts:{a:{date:'2026-12-01',revision:1},b:{date:'2026-12-02',revision:1}},workflowSharedV1:{relations:{a:{b:true},b:{a:true,c:true},c:{b:true}},archives:{a:{archivedAt:100,archivedBy:'Alice',reason:'manual'},b:{archivedAt:200,archivedBy:'Alice',reason:'auto'}}}};
}
function capture(root=fixture(),overrides={}){
  assert.equal(typeof protocol.captureScopedDeleteBase,'function','Missing scoped delete capture');
  return protocol.captureScopedDeleteBase({scope,roomId:'room-a',id:'a',root,...overrides});
}
function plan(root,base,overrides={}){
  assert.equal(typeof protocol.prepareScopedDelete,'function','Missing scoped delete planner');
  return protocol.prepareScopedDelete({scope,roomId:'room-a',root,base,now:500,...overrides});
}
function confirmed(root){const r=capture(root);assert.equal(r.ok,true);return r.base;}
test('one plan removes only the confirmed task and related metadata, preserves other records and input',()=>{
  const root=fixture(),before=structuredClone(root),r=plan(root,confirmed(root));
  assert.equal(r.ok,true);assert.equal(r.requiresTrustedCommit,true);
  assert.deepEqual(r.updates,{'tasks/a':null,'schedules/s':{id:'s',relatedTaskId:'',revision:4,title:'Keep schedule',updatedAt:500,updatedBy:'Alice'},'knowledge/k':null,'taskStarts/a':null,'workflowSharedV1/archives/a':null,'workflowSharedV1/relations/a':null,'workflowSharedV1/relations/b/a':null});
  assert.deepEqual(root,before);
});
test('new references and changed related records require reconfirmation rather than extending the deletion',()=>{
  const root=fixture(),base=confirmed(root);
  for(const modify of [r=>{r.schedules.x={id:'x',relatedTaskId:'a',revision:1};},r=>{r.knowledge.k.revision++;},r=>{r.taskStarts.a.date='2026-12-03';},r=>{r.workflowSharedV1.relations.c.a=true;},r=>{r.tasks.a.history=[{id:'new'}];},r=>{r.workflowSharedV1.archives.a.archivedAt++;}]){
    const current=structuredClone(root);modify(current);const p=plan(current,base);assert.equal(p.ok,false);assert.equal(p.updates,undefined);
  }
});
test('unrelated concurrent edits do not invalidate a confirmed deletion or enter its update set',()=>{
  const root=fixture(),base=confirmed(root);root.tasks.b.title='New';root.schedules.t.revision++;root.workflowSharedV1.relations.b.d=true;root.tasks.d={id:'d',revision:1};
  const r=plan(root,base);assert.equal(r.ok,true);assert.equal(r.updates['workflowSharedV1/relations/b/a'],null);assert.ok(!Object.hasOwn(r.updates,'workflowSharedV1/relations/b'));assert.ok(!Object.hasOwn(r.updates,'tasks/b'));
});
test('dependency use in either direction must be resolved first',()=>{
  for(const dependencies of [{a:{b:true}},{b:{a:true}}]){const root=fixture();root.workflowSharedV1.dependencies=dependencies;assert.equal(capture(root).reason,'dependency-in-use');}
});
test('duplicate source and canonical target are both protected',()=>{
  for(const duplicates of [{a:{targetId:'b',mergedAt:2,mergedBy:'Alice'}},{b:{targetId:'a',mergedAt:2,mergedBy:'Alice'}}]){const root=fixture();root.workflowSharedV1.duplicates=duplicates;assert.equal(capture(root).reason,'duplicate-protected');}
  const root=fixture();root.tasks.b.duplicateOf='a';assert.equal(capture(root).reason,'duplicate-protected');
});
test('recurring task or incoming chain reference cannot use the single-task path',()=>{
  for(const patch of [{recurrence:'weekly'},{recurringParentId:'b'},{nextRecurringTaskId:'b'},{recurrenceRule:{seriesId:'s'}}]){const root=fixture();Object.assign(root.tasks.a,patch);assert.equal(capture(root).reason,'series-protected');}
  const root=fixture();root.tasks.b.recurringParentId='a';assert.equal(capture(root).reason,'series-protected');
});
test('partial, malformed or private-bearing projections fail closed',()=>{
  for(const change of [r=>{delete r.taskStarts;},r=>{r.workflowSharedV1.relations.a.b=false;},r=>{r.workflowSharedV1.inbox={alice:{}};},r=>{r.boardPrivateV1={};},r=>{r.schedules.s.revision=Number.MAX_SAFE_INTEGER;},r=>{r.tasks.a.revision='2';},r=>{r.knowledge.k.taskId='b';}]){const root=fixture();change(root);assert.equal(capture(root).ok,false);}
});
test('scope and confirmation are bound to the same room, UID and active edit role',()=>{
  const root=fixture(),base=confirmed(root);
  for(const patch of [{scope:{...scope,role:'viewer'}},{scope:{...scope,uid:'bob'}},{scope:{...scope,status:'retired'}},{roomId:'room-b'},{base:{...base,id:'b'}},{now:0}]){assert.equal(plan(root,base,patch).ok,false);}
});
test('absence is not proof of success: without a receipt, never acknowledge an already missing task',()=>{
  const root=fixture(),base=confirmed(root);delete root.tasks.a;
  assert.equal(plan(root,base).ok,false);
});
test('malformed nested archive and duplicate maps return a rejection, not an exception or a plan',()=>{
  for(const workflow of [{duplicates:{b:null}},{duplicates:{constructor:{targetId:'c'}}},{duplicates:{b:42}},{archives:{a:7}},{archives:{a:null}}]){const root=fixture();root.workflowSharedV1=workflow;assert.equal(capture(root).ok,false);}
});
