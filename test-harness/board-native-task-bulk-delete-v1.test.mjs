import test from 'node:test';
import assert from 'node:assert/strict';
import * as writer from '../board-task-delete-v1.mjs';
import {captureDeleteBaseFromRoot} from '../task-delete-v134.js';

const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
const task=id=>({id,title:id,revision:2,recurrence:'none',knowledgeId:''});
const schedule=(id,relatedTaskId)=>({id,title:id,relatedTaskId,revision:3});
function fixture(){return {
 tasks:{a:{...task('a'),knowledgeId:'k'},b:task('b'),c:task('c')},
 schedules:{s:schedule('s','a'),t:schedule('t','b'),u:schedule('u','c')},
 knowledge:{k:{id:'k',taskId:'a',revision:1}},taskStarts:{b:{date:'2026-12-14',revision:1}},
 workflowSharedV1:null,taskRefsV1:{a:{schedules:{s:true}},b:{schedules:{t:true}},c:{schedules:{u:true}}},
 taskRefsV1Meta:{version:1,complete:true,initialTaskCount:3,initialScheduleCount:3,initialLinkedSchedules:3,initialLinkedTaskReferences:0},
 taskDeletionV1:null,knowledgeDeletionV1:null
};}
const bases=(root,ids=['a','b'])=>ids.map(id=>captureDeleteBaseFromRoot(id,root));
function harness(root,options={}){
 const reads=[],writes=[],db={};let active=true;
 const firebaseModules={ref:(target,path='')=>{assert.equal(target,db);return path;},
  get:async path=>{assert.match(path,/^rooms\/room-a\/[^/]+$/);reads.push(path);if(options.revoke)active=false;return {val:()=>structuredClone(root[path.split('/').at(-1)]??null)};},
  update:async(path,patch)=>{assert.equal(path,'');writes.push(structuredClone(patch));if(options.reject)throw Object.assign(Error('denied'),{code:'PERMISSION_DENIED'});}};
 return {reads,writes,args:{scope,roomId:'room-a',db,available:()=>active,now:500,firebaseModules}};
}
const invoke=(args,confirmationBases)=>writer.commitFormalTaskBulkDelete({...args,confirmationBases});

test('bulk deletion sends one exact atomic update and reads each allowed collection only once',async()=>{
 const root=fixture(),before=structuredClone(root),h=harness(root);
 const result=await invoke(h.args,bases(root));assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.committed,true);
 const prefix='rooms/room-a/';
 const expected={
  'tasks/a':null,'tasks/b':null,
  'schedules/s':{...root.schedules.s,relatedTaskId:'',revision:4,updatedAt:500,updatedBy:'Alice'},
  'schedules/t':{...root.schedules.t,relatedTaskId:'',revision:4,updatedAt:500,updatedBy:'Alice'},
  'knowledge/k':null,'taskStarts/b':null,'taskRefsV1/a/schedules/s':null,'taskRefsV1/b/schedules/t':null,
  'taskDeletionV1/a':{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:0,knowledgeId:'k',knowledgeRevision:1},
  'taskDeletionV1/b':{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:1,knowledgeId:'',knowledgeRevision:0},
  'knowledgeDeletionV1/k':{knowledgeRevision:1,taskId:'a',taskRevision:2,deletedBy:'Alice',deletedAt:500}
 };
 assert.deepEqual(h.writes,[Object.fromEntries(Object.entries(expected).map(([p,v])=>[prefix+p,v]))]);
 assert.equal(h.reads.length,9);assert.equal(new Set(h.reads).size,9);assert.deepEqual(root,before);
 assert.deepEqual(result.snapshot.tasks,{c:root.tasks.c});assert.deepEqual(result.snapshot.schedules.u,root.schedules.u);
 assert.deepEqual(new Set(result.affectedPaths),new Set(['tasks/a','tasks/b','schedules/s','schedules/t','knowledge/k'].map(p=>prefix+p)));
});
test('one stale, missing or protected target aborts the entire selection before any write',async()=>{
 for(const change of [r=>{r.tasks.b.revision++;},r=>{delete r.tasks.b;},r=>{r.schedules.t.title='changed';},r=>{r.tasks.b.recurrence='weekly';r.taskRefsV1.b.tasks={b:{recurrenceSeriesId:true}};},r=>{r.workflowSharedV1={relations:{c:{a:true}}};}]){
  const original=fixture(),confirmed=bases(original),root=structuredClone(original);change(root);const h=harness(root);
  const result=await invoke(h.args,confirmed);assert.equal(result.ok,false);assert.deepEqual(h.writes,[]);
 }
});
test('invalid selection, duplicate IDs and non-editor scope never read or write',async()=>{
 const root=fixture(),[a,b]=bases(root);
 for(const [selection,overrides] of [[[],{}],[[a,a],{}],[[a,null],{}],[[a,b],{scope:{...scope,role:'viewer'}}],[Array.from({length:201},(_,i)=>({...a,id:'id-'+i})),{}]]){
  const h=harness(root),result=await invoke({...h.args,...overrides},selection);assert.equal(result.ok,false);assert.deepEqual(h.reads,[]);assert.deepEqual(h.writes,[]);
 }
});
test('scope revocation prevents dispatch and a denied update is not retried or reported successful',async()=>{
 const root=fixture();const revoked=harness(root,{revoke:true});assert.equal((await invoke(revoked.args,bases(root))).ok,false);assert.deepEqual(revoked.writes,[]);
 const denied=harness(root,{reject:true});const result=await invoke(denied.args,bases(root));assert.equal(result.ok,false);assert.equal(result.error,'permission-denied');assert.equal(denied.writes.length,1);assert.deepEqual(result.affectedPaths,[]);
});
