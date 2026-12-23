// Emulator proof for the formal indexed task deletion writer and Rules.
// Runs only against the dedicated demo project; never deploys or mutates production.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {captureDeleteBaseFromRoot,captureScopedDeleteBase,prepareScopedDelete} from '../task-delete-v134.js';
import {commitFormalTaskDelete,commitFormalTaskBulkDelete,commitFormalTaskSeriesDelete} from '../board-task-delete-v1.mjs';
import {prepareScopedSeriesDelete,prepareScopedPartialSeriesDelete} from '../task-delete-v134.js';
import {captureRecurringDelete} from '../recurrence-series-v354.js';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
const rootPath='rooms/room-a/',now=500;
const collections=['tasks','schedules','knowledge','taskStarts','workflowSharedV1','taskRefsV1','taskRefsV1Meta','taskDeletionV1','knowledgeDeletionV1'];
const memberRow=(role,approved=true)=>({role,approved,displayName:'Alice'});
const task=(id,extra={})=>({id,title:'Task '+id,revision:2,knowledgeId:'',recurrence:'none',nextRecurringTaskId:'',recurringParentId:'',...extra});
const schedule=(id,relatedTaskId,series='')=>({
 id,title:'Schedule '+id,startAt:'2026-12-14T01:00:00.000Z',endAt:'2026-12-14T02:00:00.000Z',
 assignee:'Alice',category:'IT',location:'Office',memo:'Preserve',relatedTaskId,
 recurrenceSeriesId:series,recurrenceDate:series?'2026-12-14':'',
 createdAt:10,createdBy:'Bob',updatedAt:20,updatedBy:'Bob',revision:3,
 lastChange:{label:'Edit',summary:'Prior edit',details:['Keep detail']}
});
const guide={id:'k',taskId:'a',title:'Guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:'Bob',createdAt:30,revision:3};
const startRow={date:'2026-12-13',revision:2,updatedAt:20,updatedBy:'Bob'};
const newTask={
 id:'fresh',title:'New task',description:'',assignee:'Alice',status:'Open',priority:'中',category:'IT',
 requester:'',dueDate:'',dueTime:'',recurrence:'none',
 recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},
 pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:100,updatedAt:100,
 completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''
};
const seed={
 boardAccessV1:{
  'room-a':{alice:memberRow('editor'),viewer:memberRow('viewer'),revoked:memberRow('editor',false)},
  'room-b':{other:memberRow('editor')}
 },
 rooms:{
  'room-a':{
   tasks:{a:task('a',{knowledgeId:'k'}),b:task('b')},
   schedules:{s:schedule('s','a'),t:schedule('t','a','copy-old'),u:schedule('u','b')},
   knowledge:{k:guide},
   taskStarts:{a:startRow,b:{...startRow,revision:1}},
   taskRefsV1:{a:{schedules:{s:true,t:true}},b:{schedules:{u:true}}},
   taskRefsV1Meta:{version:1,complete:true,initialTaskCount:2,initialScheduleCount:3,initialLinkedSchedules:3,initialLinkedTaskReferences:0}
  },
  'room-b':{tasks:{a:task('a')}}
 },
 boardPrivateV1:{'room-a':{other:{marker:'unchanged'}}}
};
function projectRoom(room){return {...Object.fromEntries(collections.map(key=>[key,room[key]??null])),...(Object.hasOwn(room,'workflowRelationGuardV1')?{workflowRelationGuardV1:room.workflowRelationGuardV1}:{})};}
function planPatch(room,id){
 const root=projectRoom(room);
 const captured=captureScopedDeleteBase({scope,roomId:scope.roomId,id,root});
 assert.equal(captured.ok,true,JSON.stringify(captured));
 const prepared=prepareScopedDelete({scope,roomId:scope.roomId,root,base:captured.base,now});
 assert.equal(prepared.ok,true,JSON.stringify(prepared));
 return Object.fromEntries(Object.entries(prepared.updates).map(([path,value])=>[rootPath+path,value]));
}
const complete=planPatch(seed.rooms['room-a'],'a');
const taskPath=rootPath+'tasks/a',knowledgePath=rootPath+'knowledge/k',startPath=rootPath+'taskStarts/a';
const taskFencePath=rootPath+'taskDeletionV1/a',knowledgeFencePath=rootPath+'knowledgeDeletionV1/k';
const schedulePath=id=>rootPath+'schedules/'+id;
const edgePath=id=>rootPath+'taskRefsV1/a/schedules/'+id;
function expectedAfter(){
 const expected=structuredClone(seed),room=expected.rooms['room-a'];
 delete room.tasks.a;delete room.knowledge;delete room.taskStarts.a;delete room.taskRefsV1.a;
 for(const id of ['s','t'])room.schedules[id]={...room.schedules[id],relatedTaskId:'',revision:4,updatedAt:500,updatedBy:'Alice'};
 room.taskDeletionV1={a:{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:2,knowledgeId:'k',knowledgeRevision:3}};
 room.knowledgeDeletionV1={k:{knowledgeRevision:3,taskId:'a',taskRevision:2,deletedBy:'Alice',deletedAt:500}};
 return expected;
}
async function withRules(fn,activeRules=rules){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules:activeRules}});
 try{
  const admin=callback=>env.withSecurityRulesDisabled(context=>callback(context.database()));
  const claims={email_verified:true,firebase:{sign_in_provider:'password'}};
  const who=(uid,extra={})=>env.authenticatedContext(uid,{...claims,...extra}).database();
  const alice=who('alice');
  // withSecurityRulesDisabled returns void; capture the actual admin read inside its callback.
  const snapshot=async()=>{
   let value;
   await admin(async db=>{value=(await get(ref(db))).val();});
   assert.ok(value?.rooms?.['room-a']&&value?.rooms?.['room-b'],'Expected seeded emulator root');
   return value;
  };
  const reset=(root=seed)=>admin(db=>set(ref(db),root));
  const write=patch=>update(ref(alice),patch);
  const deny=async(db,patch,label=Object.keys(patch).join(', '))=>{
   const before=await snapshot();
   try{await assertFails(update(ref(db),patch));}
   catch(error){throw new Error('Expected rejection: '+label,{cause:error});}
   assert.deepEqual(await snapshot(),before,'Rejected update must leave the entire database unchanged: '+label);
  };
  await fn({env,admin,who,alice,snapshot,reset,write,deny});
 }finally{await env.cleanup();}
}

test('editor can read the complete index and deletion fences; viewer cannot',async()=>withRules(async({who,alice,reset})=>{
 await reset();
 for(const key of ['taskRefsV1','taskRefsV1Meta','taskDeletionV1','knowledgeDeletionV1']){
  await assertSucceeds(get(ref(alice,rootPath+key)));
  await assertFails(get(ref(who('viewer'),rootPath+key)));
 }
}));

test('formal writer commits task, linked schedules, knowledge, start, backlinks and receipts atomically',async()=>withRules(async({alice,reset,snapshot})=>{
 await reset();
 const confirmationBase=captureDeleteBaseFromRoot('a',seed.rooms['room-a']);
 const result=await commitFormalTaskDelete({
  scope,roomId:scope.roomId,db:alice,available:()=>true,confirmationBase,now,
  firebaseModules:{ref,get,update}
 });
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.committed,true);
 assert.deepEqual(await snapshot(),expectedAfter());
}));

test('omitting any required leaf or writing one leaf alone is rejected without partial changes',async()=>withRules(async({alice,reset,deny})=>{
 await reset();
 for(const path of Object.keys(complete)){const partial={...complete};delete partial[path];await deny(alice,partial);}
 for(const path of [taskPath,knowledgePath,startPath,taskFencePath,knowledgeFencePath,schedulePath('s'),edgePath('s')]){
  await deny(alice,{[path]:complete[path]});
 }
 await deny(alice,{...complete,[taskFencePath]:{...complete[taskFencePath],extra:true}});
}));

test('stale task, knowledge, start and schedule revisions reject the old confirmation',async()=>withRules(async({alice,reset,deny})=>{
 for(const change of [
  room=>room.tasks.a.revision++,
  room=>room.knowledge.k.revision++,
  room=>room.taskStarts.a.revision++,
  room=>room.schedules.t.revision++
 ]){
  const newer=structuredClone(seed);change(newer.rooms['room-a']);await reset(newer);await deny(alice,complete);
 }
}));

test('a newly linked schedule prevents deletion using an older confirmation',async()=>withRules(async({alice,reset,deny,write})=>{
 await reset();
 const late={...schedule('late','a'),revision:1,createdBy:'Alice',updatedBy:'Alice',createdAt:now,updatedAt:now};
 await assertSucceeds(write({[schedulePath('late')]:late,[edgePath('late')]:true}));
 await deny(alice,complete);
}));

test('schedule content and series identity cannot be changed during task deletion',async()=>withRules(async({alice,reset,deny})=>{
 await reset();
 for(const patch of [
  {title:'Altered'},{memo:'Altered'},{assignee:'Other'},{category:'Other'},{location:'Other'},
  {startAt:'2026-12-14T00:30:00.000Z'},{endAt:'2026-12-14T03:00:00.000Z'},
  {recurrenceSeriesId:'another'},{recurrenceDate:'2026-12-15'},
  {lastChange:{label:'Edit',summary:'Changed',details:['Keep detail']}},
  {lastChange:{label:'Edit',summary:'Prior edit',details:['Changed detail']}},
  {lastChange:null},{updatedAt:now+1},{relatedTaskId:'b'}
 ]){
  await deny(alice,{...complete,[schedulePath('t')]:{...complete[schedulePath('t')],...patch}},'schedule '+Object.keys(patch).join(','));
 }
 await deny(alice,{...complete,[schedulePath('s')]:null,[rootPath+'scheduleDeletionV1/s']:{scheduleRevision:3,deletedBy:'Alice',deletedAt:now}},'linked schedule must not be deleted');
}));

test('task without knowledge, start or schedules can be deleted but its ID remains fenced',async()=>withRules(async({alice,reset,write,snapshot,deny})=>{
 await reset();
 const freshPath=rootPath+'tasks/fresh';
 await assertSucceeds(write({[freshPath]:newTask}));
 const before=await snapshot();
 const confirmationBase=captureDeleteBaseFromRoot('fresh',before.rooms['room-a']);
 const result=await commitFormalTaskDelete({
  scope,roomId:scope.roomId,db:alice,available:()=>true,confirmationBase,now,
  firebaseModules:{ref,get,update}
 });
 assert.equal(result.ok,true,JSON.stringify(result));
 const after=await snapshot();
 const expected=structuredClone(before);
 delete expected.rooms['room-a'].tasks.fresh;
 expected.rooms['room-a'].taskDeletionV1={fresh:{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:1,startRevision:0,knowledgeId:'',knowledgeRevision:0}};
 assert.deepEqual(after,expected);
 await deny(alice,{[freshPath]:newTask});
}));

test('incoming recurrence and duplicate references are protected by the immutable index',async()=>withRules(async({alice,reset,deny})=>{
 for(const relation of [
  {field:'recurringParentId',edge:'recurringParentId'},
  {field:'duplicateOf',edge:'duplicateOf'}
 ]){
  const changed=structuredClone(seed);
  changed.rooms['room-a'].tasks.b[relation.field]='a';
  Object.assign(changed.rooms['room-a'].taskRefsV1.a,relation.field==='duplicateOf'?{duplicates:{b:true}}:{tasks:{b:{[relation.edge]:true}}});
  changed.rooms['room-a'].taskRefsV1Meta.initialLinkedTaskReferences=1;
  await reset(changed);
  const captured=captureScopedDeleteBase({scope,roomId:scope.roomId,id:'a',root:projectRoom(changed.rooms['room-a'])});
  assert.equal(captured.ok,false);
  await deny(alice,complete);
 }
}));

test('recurring root tasks and any workflow graph are not eligible for single-task deletion',async()=>withRules(async({alice,reset,deny})=>{
 const recurring=structuredClone(seed);
 recurring.rooms['room-a'].tasks.a.recurrence='weekly';
 recurring.rooms['room-a'].tasks.a.recurrenceRule={seriesId:'a'};
 recurring.rooms['room-a'].taskRefsV1.a.tasks={a:{recurrenceSeriesId:true}};
 recurring.rooms['room-a'].taskRefsV1Meta.initialLinkedTaskReferences=1;
 await reset(recurring);await deny(alice,complete);
 const workflow=structuredClone(seed);
 workflow.rooms['room-a'].workflowSharedV1={relations:{a:{b:true}}};
 await reset(workflow);await deny(alice,complete);
}));

test('task deletion fences and initial reference metadata are immutable',async()=>withRules(async({alice,reset,deny,write,snapshot})=>{
 await reset();
 await deny(alice,{[rootPath+'taskRefsV1Meta/complete']:false});
 await deny(alice,{[taskFencePath]:{...complete[taskFencePath],deletedAt:now+1}});
 await deny(alice,{[rootPath+'taskRefsV1/a/tasks/b']:{duplicateOf:true}});await deny(alice,{[rootPath+'taskRefsV1/a/duplicates/b']:true});
 await assertSucceeds(write(complete));
 assert.deepEqual(await snapshot(),expectedAfter());
 await deny(alice,{[taskFencePath]:null});
 await deny(alice,{[taskFencePath+'/deletedAt']:now+1});
 await deny(alice,{[knowledgeFencePath]:null});
 await deny(alice,{[knowledgeFencePath+'/deletedAt']:now+1});
 await deny(alice,{[taskPath]:{...newTask,id:'a'}});
}));

test('unauthorized users cannot read or delete indexed task data',async()=>withRules(async({env,who,alice,reset,deny})=>{
 await reset();
 const actors=[
  who('viewer'),who('revoked'),who('other'),
  who('alice',{email_verified:false}),
  who('alice',{firebase:{sign_in_provider:'google.com'}}),
  env.unauthenticatedContext().database()
 ];
 for(const db of actors){
  await deny(db,complete);
  await assertFails(get(ref(db,rootPath+'taskRefsV1')));
 }
}));

test('formal writer fails closed when the immutable completeness marker is missing',async()=>withRules(async({alice,reset})=>{
 const incomplete=structuredClone(seed);
 delete incomplete.rooms['room-a'].taskRefsV1Meta;
 await reset(incomplete);
 const confirmationBase=captureDeleteBaseFromRoot('a',incomplete.rooms['room-a']);
 const result=await commitFormalTaskDelete({
  scope,roomId:scope.roomId,db:alice,available:()=>true,confirmationBase,now,
  firebaseModules:{ref,get,update}
 });
 assert.equal(result.ok,false);assert.equal(result.error,'task-reference-index-incomplete');
}));

test('bulk task deletion commits all selected independent tasks with exact room and cross-room preservation',async()=>withRules(async({alice,reset,snapshot})=>{
 const before=structuredClone(seed);
 before.rooms['room-a'].tasks.c=task('c');
 before.rooms['room-a'].taskRefsV1Meta.initialTaskCount=3;
 await reset(before);
 const confirmationBases=['a','b'].map(id=>captureDeleteBaseFromRoot(id,before.rooms['room-a']));
 const result=await commitFormalTaskBulkDelete({
  scope,roomId:scope.roomId,db:alice,available:()=>true,confirmationBases,now,
  firebaseModules:{ref,get,update}
 });
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.committed,true);
 const expected=expectedAfter(),room=expected.rooms['room-a'];
 room.tasks={c:before.rooms['room-a'].tasks.c};
 room.taskRefsV1Meta.initialTaskCount=3;
 delete room.taskStarts;delete room.taskRefsV1;
 room.schedules.u={...before.rooms['room-a'].schedules.u,relatedTaskId:'',revision:4,updatedAt:500,updatedBy:'Alice'};
 room.taskDeletionV1.b={actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:1,knowledgeId:'',knowledgeRevision:0};
 assert.deepEqual(await snapshot(),expected);
}));

test('bulk task deletion rejects a missing selected task receipt with no partial changes',async()=>withRules(async({alice,reset,deny})=>{
 await reset();
 const combined={...complete,...planPatch(seed.rooms['room-a'],'b')};
 delete combined[rootPath+'taskDeletionV1/b'];
 await deny(alice,combined,'second selected task receipt omitted');
}));

test('bulk task deletion rolls back every selected task if a revision changes after reading',async()=>withRules(async({alice,admin,reset,snapshot})=>{
 await reset();
 const confirmationBases=['a','b'].map(id=>captureDeleteBaseFromRoot(id,seed.rooms['room-a']));
 let submitted=0;
 const result=await commitFormalTaskBulkDelete({
  scope,roomId:scope.roomId,db:alice,available:()=>true,confirmationBases,now,
  firebaseModules:{ref,get,update:async(target,patch)=>{
   submitted++;
   await admin(db=>set(ref(db,rootPath+'tasks/b/revision'),3));
   return update(target,patch);
  }}
 });
 assert.equal(submitted,1);assert.equal(result.ok,false);assert.equal(result.error,'permission-denied');
 const expected=structuredClone(seed);expected.rooms['room-a'].tasks.b.revision=3;
 assert.deepEqual(await snapshot(),expected);
}));

function recurringRoot(id,seriesId=id){
 return {...newTask,id,recurrence:'weekly',dueDate:'2026-12-14',
  recurrenceRule:{...newTask.recurrenceRule,seriesId,anchorDate:'2026-12-14',occurrenceDate:'2026-12-14'}};
}
const rootSelfEdge=id=>rootPath+'taskRefsV1/'+id+'/tasks/'+id+'/recurrenceSeriesId';

test('recurring root creation commits the exact self edge for explicit and implicit series identity',async()=>withRules(async({reset,write,snapshot})=>{
 await reset();
 const expected=structuredClone(seed),room=expected.rooms['room-a'];
 for(const [id,seriesId] of [['weekly-root','weekly-root'],['implicit-root','']]){
  const record=recurringRoot(id,seriesId);
  await assertSucceeds(write({[rootPath+'tasks/'+id]:record,[rootSelfEdge(id)]:true}));
  room.tasks[id]=record;
  room.taskRefsV1[id]={tasks:{[id]:{recurrenceSeriesId:true}}};
  assert.deepEqual(await snapshot(),expected);
 }
 const {verifyTaskReferenceIndex}=await import('../task-reference-index-v1.mjs');
 assert.equal(verifyTaskReferenceIndex(room).ok,true);
}));

test('recurring root creation supports the actual start-date and schedule promotion writer',async()=>withRules(async({alice,reset,snapshot})=>{
 const initial=structuredClone(seed);
 const room=initial.rooms['room-a'];
 room.schedules.free=schedule('free','');
 room.taskRefsV1Meta.initialScheduleCount++;
 await reset(initial);
 const {runInNewContext}=await import('node:vm');
 const context={window:{}};
 runInNewContext(readFileSync(new URL('../workspace-start-date-v548.js',import.meta.url),'utf8'),context);
 const task=recurringRoot('promoted-root');
 const source=room.schedules.free;
 const result=await context.window.WorkBoardStartDatePersistenceV548.commitFormalTaskStart({
  scope,roomId:scope.roomId,currentTask:null,currentStart:null,nextTask:task,create:true,
  date:'2026-12-13',expectedStartRevision:0,now,db:alice,available:()=>true,
  firebaseModules:{ref,update},scheduleLink:{currentSchedule:source,expectedRevision:source.revision}
 });
 assert.equal(result.committed,true);
 room.tasks[task.id]=task;
 room.schedules.free={...source,relatedTaskId:task.id,revision:source.revision+1,updatedBy:'Alice',updatedAt:now};
 room.taskStarts[task.id]={date:'2026-12-13',revision:1,updatedBy:'Alice',updatedAt:now};
 room.taskRefsV1[task.id]={schedules:{free:true},tasks:{[task.id]:{recurrenceSeriesId:true}}};
 assert.deepEqual(await snapshot(),initial);
 const {verifyTaskReferenceIndex}=await import('../task-reference-index-v1.mjs');
 assert.equal(verifyTaskReferenceIndex(room).ok,true);
}));

test('recurring root creation rejects missing, fabricated and cross-task edges atomically',async()=>withRules(async({alice,reset,deny,who})=>{
 await reset();
 const id='new-root',path=rootPath+'tasks/'+id,edge=rootSelfEdge(id),record=recurringRoot(id);
 const patch={[path]:record,[edge]:true};
 for(const invalid of [
  {[path]:record},
  {[edge]:true},
  {[path]:record,[rootPath+'taskRefsV1/a/tasks/'+id+'/recurrenceSeriesId']:true},
  {...patch,[rootPath+'taskRefsV1/'+id+'/tasks/a/recurrenceSeriesId']:true},
  {...patch,[path]:recurringRoot(id,'a')},
  {...patch,[path]:{...newTask,id}},
  {...patch,[edge]:false},
  {...patch,[rootPath+'taskRefsV1/'+id+'/tasks/'+id+'/nextRecurringTaskId']:true}
 ])await deny(alice,invalid);
 for(const uid of ['viewer','revoked','other'])await deny(who(uid),patch);
 const unverified=who('alice',{email_verified:false});
 await deny(unverified,patch);
}));

test('recurring root creation requires the completed versioned reference index',async()=>withRules(async({alice,reset,deny})=>{
 const id='unready-root',patch={[rootPath+'tasks/'+id]:recurringRoot(id),[rootSelfEdge(id)]:true};
 for(const mode of ['absent','incomplete','unknown-version']){
  const initial=structuredClone(seed),room=initial.rooms['room-a'];
  if(mode==='absent')delete room.taskRefsV1Meta;
  if(mode==='incomplete')room.taskRefsV1Meta.complete=false;
  if(mode==='unknown-version')room.taskRefsV1Meta.version=2;
  await reset(initial);
  await deny(alice,patch,mode);
 }
}));

test('recurring root creation preserves existing graph during later ordinary edits',async()=>withRules(async({alice,reset,write,deny,snapshot})=>{
 const id='editable-root',path=rootPath+'tasks/'+id,edge=rootSelfEdge(id),record=recurringRoot(id);
 await reset();
 await assertSucceeds(write({[path]:record,[edge]:true}));
 const edited={...record,title:'Edited root',revision:2,updatedAt:now,
  recurrenceRule:{...record.recurrenceRule,interval:2}};
 await assertSucceeds(write({[path]:edited}));
 const expected=structuredClone(seed),room=expected.rooms['room-a'];
 room.tasks[id]=edited;room.taskRefsV1[id]={tasks:{[id]:{recurrenceSeriesId:true}}};
 assert.deepEqual(await snapshot(),expected);
 const next={...edited,revision:3};
 // A plain cadence change is covered by the established recurrence mode authority.
 for(const invalid of [
  {[edge]:null},
  {[path]:{...next,recurrence:'none',recurrenceRule:{...next.recurrenceRule,seriesId:''}},[edge]:null},
  {[path]:{...next,recurrenceRule:{...next.recurrenceRule,seriesId:'a'}}},
  {[path]:{...next,duplicateOf:'a'}},
  {[rootPath+'tasks/a']:{...room.tasks.a,recurrence:'weekly',revision:3,updatedBy:'Alice'},[rootSelfEdge('a')]:true}
 ])await deny(alice,invalid);
}));

function successorFixture(implicit=false){
 const initial=structuredClone(seed),room=initial.rooms['room-a'],id='series-root';
 const parent={...recurringRoot(id,implicit?'':id),revision:2};
 room.tasks[id]=parent;
 room.taskRefsV1[id]={tasks:{[id]:{recurrenceSeriesId:true}}};
 room.taskRefsV1Meta.initialTaskCount++;
 room.taskRefsV1Meta.initialLinkedTaskReferences++;
 return {initial,parent};
}
function successorIntent(parent,day){
 const seriesId=parent.recurrenceRule.seriesId||parent.id,childId='rec-'+seriesId+'-'+day;
 const completedParent={...structuredClone(parent),status:'\u5b8c\u4e86',revision:parent.revision+1,
  nextRecurringTaskId:childId,updatedBy:'Alice',updatedAt:now,completedAt:now,
  recurrenceRule:{...parent.recurrenceRule,generatedCount:parent.recurrenceRule.generatedCount+1}};
 const child={...structuredClone(completedParent),id:childId,status:'Open',revision:1,
  recurringParentId:parent.id,operationId:childId,nextRecurringTaskId:'',knowledgeId:'',
  createdBy:'Alice',createdAt:now,completedAt:0,dueDate:day,
  recurrenceRule:{...completedParent.recurrenceRule,seriesId,occurrenceDate:day}};
 return {scope,roomId:scope.roomId,currentParent:parent,completedParent,child};
}
function successorPatch(intent){
 const {currentParent:p,completedParent:n,child:c}=intent;
 const series=p.recurrenceRule.seriesId||p.id;
 return {[rootPath+'tasks/'+p.id]:n,[rootPath+'tasks/'+c.id]:c,
  [rootPath+'taskRefsV1/'+c.id+'/tasks/'+p.id+'/nextRecurringTaskId']:true,
  [rootPath+'taskRefsV1/'+p.id+'/tasks/'+c.id+'/recurringParentId']:true,
  [rootPath+'taskRefsV1/'+series+'/tasks/'+c.id+'/recurrenceSeriesId']:true};
}
function applyExpectedSuccessor(expected,intent){
 const room=expected.rooms['room-a'],p=intent.currentParent,n=intent.completedParent,c=intent.child,series=c.recurrenceRule.seriesId;
 room.tasks[p.id]=n;room.tasks[c.id]=c;
 room.taskRefsV1[c.id]={tasks:{[p.id]:{nextRecurringTaskId:true}}};
 room.taskRefsV1[p.id].tasks[c.id]={recurringParentId:true};
 (room.taskRefsV1[series].tasks[c.id]??={}).recurrenceSeriesId=true;
}

test('recurring successor commits explicit and implicit roots and the next generation atomically',async()=>withRules(async({alice,reset,snapshot})=>{
 const {commitFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 const {verifyTaskReferenceIndex}=await import('../task-reference-index-v1.mjs');
 for(const implicit of [false,true]){
  const {initial,parent}=successorFixture(implicit);
  await reset(initial);
  const expected=structuredClone(initial);
  let current=parent;
  for(const day of ['2026-12-21','2026-12-28']){
   const intent=successorIntent(current,day);
   const result=await commitFormalRecurringCompletion({...intent,db:alice,available:()=>true,firebaseModules:{ref,update}});
   assert.equal(result.committed,true);
   assert.equal(result.createdId,intent.child.id);
   applyExpectedSuccessor(expected,intent);
   assert.deepEqual(await snapshot(),expected);
   assert.equal(verifyTaskReferenceIndex(expected.rooms['room-a']).ok,true);
   current=intent.child;
  }
 }
}));

test('recurring successor rejects each missing record or inverse edge without partial changes',async()=>withRules(async({alice,reset,deny})=>{
 const {initial,parent}=successorFixture(),intent=successorIntent(parent,'2026-12-21'),patch=successorPatch(intent);
 await reset(initial);
 for(const path of Object.keys(patch)){
  const partial={...patch};delete partial[path];await deny(alice,partial,'omitted '+path);
 }
 for(const path of Object.keys(patch))await deny(alice,{[path]:patch[path]},'single leaf '+path);
 await deny(alice,{...patch,[rootPath+'taskRefsV1/a/tasks/'+intent.child.id+'/recurrenceSeriesId']:true});
 await deny(alice,{...patch,[rootPath+'taskRefsV1/a/duplicates/'+intent.child.id]:true});
}));

test('recurring successor refuses forged relationships and counters',async()=>withRules(async({alice,reset,deny})=>{
 const {initial,parent}=successorFixture(),intent=successorIntent(parent,'2026-12-21'),patch=successorPatch(intent);
 const p=rootPath+'tasks/'+parent.id,c=rootPath+'tasks/'+intent.child.id;
 await reset(initial);
 for(const bad of [
  {...patch,[p]:{...intent.completedParent,status:'Open'}},
  {...patch,[c]:{...intent.child,recurringParentId:'a'}},
  {...patch,[c]:{...intent.child,operationId:'other'}},
  {...patch,[c]:{...intent.child,recurrenceRule:{...intent.child.recurrenceRule,seriesId:'a'}}},
  {...patch,[c]:{...intent.child,recurrenceRule:{...intent.child.recurrenceRule,occurrenceDate:'2026-12-20'}}},
  {...patch,[p]:{...intent.completedParent,recurrenceRule:{...intent.completedParent.recurrenceRule,generatedCount:3}},
   [c]:{...intent.child,recurrenceRule:{...intent.child.recurrenceRule,generatedCount:3}}},
  {...patch,[c]:{...intent.child,knowledgeId:'k'}},
  {...patch,[c]:{...intent.child,completedAt:now}}
 ])await deny(alice,bad);
}));

test('recurring successor denies stale, repeated, fenced or unauthorized generation',async()=>withRules(async({alice,reset,write,deny,who})=>{
 const {initial,parent}=successorFixture(),intent=successorIntent(parent,'2026-12-21'),patch=successorPatch(intent);
 await reset(initial);
 for(const uid of ['viewer','revoked','other'])await deny(who(uid),patch);
 await deny(who('alice',{email_verified:false}),patch);
 await assertSucceeds(write(patch));await deny(alice,patch,'replay');
 for(const mutate of [
  room=>{room.tasks[parent.id].revision++;},
  room=>{room.tasks[intent.child.id]={...intent.child};},
  room=>{room.taskDeletionV1={[intent.child.id]:{actorUid:'alice',deletedBy:'Alice',deletedAt:100,taskRevision:1,startRevision:0,knowledgeId:'',knowledgeRevision:0}};},
  room=>{delete room.taskRefsV1[parent.id];},
  room=>{room.taskRefsV1Meta.complete=false;}
 ]){
  const changed=structuredClone(initial);mutate(changed.rooms['room-a']);await reset(changed);await deny(alice,patch);
 }
}));

test('recurring successor preserves the committed count and refuses count or date overflow',async()=>withRules(async({alice,reset,deny})=>{
 for(const mode of ['count','date']){
  const {initial,parent}=successorFixture();
  Object.assign(parent.recurrenceRule,mode==='count'?{endMode:'count',count:1,generatedCount:1}:{endMode:'date',endDate:'2026-12-20'});
  await reset(initial);
  await deny(alice,successorPatch(successorIntent(parent,'2026-12-21')),mode);
 }
 const {initial,parent}=successorFixture();
 await reset(initial);
 await deny(alice,{[rootPath+'tasks/'+parent.id]:{...parent,revision:3,updatedBy:'Alice',recurrenceRule:{...parent.recurrenceRule,generatedCount:1}}},'ordinary counter edit');
}));

test('recurring successor saves a changed start date in the same authorized update',async()=>withRules(async({alice,reset,snapshot})=>{
 const {commitFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 for(const currentStart of [null,{date:'2026-12-10',revision:2,updatedAt:20,updatedBy:'Bob'}]){
  const {initial,parent}=successorFixture(),room=initial.rooms['room-a'];
  if(currentStart)room.taskStarts[parent.id]=currentStart;
  await reset(initial);
  const intent=successorIntent(parent,'2026-12-21');
  const result=await commitFormalRecurringCompletion({...intent,db:alice,available:()=>true,firebaseModules:{ref,update},
   startChange:{currentStart,expectedRevision:currentStart?.revision??0,date:'2026-12-11',now}});
  assert.equal(result.committed,true);
  assert.equal(result.affectedPaths.length,6);
  const expected=structuredClone(initial);
  applyExpectedSuccessor(expected,intent);
  expected.rooms['room-a'].taskStarts[parent.id]={date:'2026-12-11',revision:(currentStart?.revision??0)+1,updatedAt:now,updatedBy:'Alice'};
  assert.deepEqual(await snapshot(),expected);
 }
}));

test('recurring successor start-date conflict rejects the entire update',async()=>withRules(async({alice,reset,deny})=>{
 const {initial,parent}=successorFixture(),intent=successorIntent(parent,'2026-12-21');
 initial.rooms['room-a'].taskStarts[parent.id]={date:'2026-12-10',revision:2,updatedAt:20,updatedBy:'Bob'};
 const start=rootPath+'taskStarts/'+parent.id;
 const patch={...successorPatch(intent),[start]:{date:'2026-12-11',revision:3,updatedAt:now,updatedBy:'Alice'}};
 await reset(initial);
 await deny(alice,{[start]:patch[start]},'start without task revision');
 await deny(alice,{...patch,[start]:{...patch[start],date:'2026-12-15'}},'start after due');
 for(const path of Object.keys(successorPatch(intent))){
  const partial={...patch};delete partial[path];await deny(alice,partial,'missing '+path);
 }
 const changed=structuredClone(initial);
 changed.rooms['room-a'].taskStarts[parent.id].revision++;
 await reset(changed);await deny(alice,patch,'stale start revision');
}));

// Positive, atomic proof for a newly admitted native task. Old room data
// remains protected and the migration completeness flag stays false.
const nativeProofId='native-task-v1-0123456789abcdef0123456789abcdef';
const nativeProofPath=rootPath+'taskRecurrenceHistoryV1/nativeRoots/'+nativeProofId;
const nativeProofTaskPath=rootPath+'tasks/'+nativeProofId;
const nativeHistoryPath=rootPath+'taskRecurrenceHistoryV1';
function nativeProofSeed(){
 const initial=structuredClone(seed);
 initial.rooms['room-a'].taskRecurrenceHistoryV1={version:1,complete:false,protected:{a:true,b:true}};
 return initial;
}
function nativeProofRecord(mode='none',implicit=false){
 return mode==='none'?{...structuredClone(newTask),id:nativeProofId}:recurringRoot(nativeProofId,implicit?'':nativeProofId);
}
async function nativeProofCreatePatch(task){
 const {planFormalNativeRootCreation}=await import('../board-recurring-task-v1.mjs');
 const result=planFormalNativeRootCreation({scope,roomId:scope.roomId,task});
 assert.equal(result.ok,true,JSON.stringify(result));return result.patch;
}
function expectedNativeCreation(initial,task){
 const expected=structuredClone(initial),room=expected.rooms['room-a'];
 room.tasks[nativeProofId]=structuredClone(task);
 room.taskRecurrenceHistoryV1.nativeRoots={[nativeProofId]:'unused'};
 if(task.recurrence!=='none')room.taskRefsV1[nativeProofId]={tasks:{[nativeProofId]:{recurrenceSeriesId:true}}};
 return expected;
}

test('native root proof authority creates ordinary and recurring roots with a mandatory immutable marker',async()=>withRules(async({reset,write,alice,deny,snapshot})=>{
 for(const [mode,implicit] of [['none',false],['weekly',false],['weekly',true]]){
  const initial=nativeProofSeed(),task=nativeProofRecord(mode,implicit),patch=await nativeProofCreatePatch(task);
  await reset(initial);
  const withoutProof={...patch};delete withoutProof[nativeProofPath];await deny(alice,withoutProof,'root without proof');
  await deny(alice,{[nativeProofPath]:'unused'},'proof without task');
  await deny(alice,{...patch,[nativeProofPath]:'generated'},'forged initial state');
  await assertSucceeds(write(patch));assert.deepEqual(await snapshot(),expectedNativeCreation(initial,task));
  await deny(alice,{[nativeProofPath]:null},'erase proof');
  await deny(alice,{[nativeProofPath]:'generated'},'advance without generation');
  await assertFails(get(ref(alice,nativeProofPath)));
 }
}));
test('native root proof authority refuses absent history metadata, occupied identities and unauthorized admission',async()=>withRules(async({reset,who,alice,deny})=>{
 const initial=nativeProofSeed(),task=nativeProofRecord(),patch=await nativeProofCreatePatch(task);
 for(const mutate of [r=>delete r.taskRecurrenceHistoryV1,r=>{r.taskRecurrenceHistoryV1.version=2;},r=>{r.taskRecurrenceHistoryV1.protected[nativeProofId]=true;},r=>{r.taskRecurrenceHistoryV1.nativeRoots={[nativeProofId]:'unused'};},r=>{r.tasks[nativeProofId]=task;}]){
  const invalid=structuredClone(initial);mutate(invalid.rooms['room-a']);await reset(invalid);await deny(alice,patch);
 }
 await reset(initial);for(const uid of ['viewer','revoked','other'])await deny(who(uid),patch);
 await deny(who('alice',{email_verified:false}),patch);
 await deny(alice,{[nativeHistoryPath+'/complete']:true});
 await deny(alice,{[nativeHistoryPath+'/protected/a']:null});
 await deny(alice,{[nativeHistoryPath+'/nativeRoots/b']:'unused'});
 const malformed='native-task-v1-invalid',child='rec-'+nativeProofId+'-2026-12-21';
 await deny(alice,{[rootPath+'tasks/'+malformed]:{...task,id:malformed}});
 await deny(alice,{[rootPath+'tasks/'+child]:{...task,id:child}});
}));
async function nativeProofEditPatch(initial,mode){
 const {planFormalRecurringRootEdit}=await import('../board-recurring-task-v1.mjs');
 const room=initial.rooms['room-a'];
 const rule={...structuredClone(newTask.recurrenceRule),anchorDate:mode==='none'?'':'2026-12-14',seriesId:mode==='none'?'':nativeProofId,occurrenceDate:'',selectedDates:[]};
 const result=planFormalRecurringRootEdit({scope,roomId:scope.roomId,root:projectRoom(room),id:nativeProofId,expectedRevision:room.tasks[nativeProofId].revision,recurrence:mode,recurrenceRule:rule,now});
 assert.equal(result.ok,true,JSON.stringify(result));return result.patch;
}
function expectedNativeEdit(initial,patch){
 const expected=structuredClone(initial),room=expected.rooms['room-a'];
 room.tasks[nativeProofId]=structuredClone(patch[nativeProofTaskPath]);delete room.tasks[nativeProofId].recurrenceRule.selectedDates;
 const edge=rootSelfEdge(nativeProofId);
 if(patch[edge]===true)room.taskRefsV1[nativeProofId]={tasks:{[nativeProofId]:{recurrenceSeriesId:true}}};
 if(patch[edge]===null)delete room.taskRefsV1[nativeProofId];
 return expected;
}
test('native root proof authority permits mode changes with positive proof while complete remains false',async()=>withRules(async({reset,write,snapshot,alice,deny})=>{
 const initial=nativeProofSeed(),task=nativeProofRecord();await reset(initial);await assertSucceeds(write(await nativeProofCreatePatch(task)));
 let expected=expectedNativeCreation(initial,task);
 for(const mode of ['daily','weekly','none']){
  const patch=await nativeProofEditPatch(expected,mode);
  if(Object.hasOwn(patch,rootSelfEdge(nativeProofId)))await deny(alice,{[nativeProofTaskPath]:patch[nativeProofTaskPath]});
  await assertSucceeds(write(patch));expected=expectedNativeEdit(expected,patch);assert.deepEqual(await snapshot(),expected);
 }
 assert.equal(expected.rooms['room-a'].taskRecurrenceHistoryV1.complete,false);
 assert.equal(expected.rooms['room-a'].taskRecurrenceHistoryV1.nativeRoots[nativeProofId],'unused');
}));
test('native root proof authority rejects missing or generated proof even if legacy completeness or record fields appear safe',async()=>withRules(async({reset,alice,deny})=>{
 const initial=expectedNativeCreation(nativeProofSeed(),nativeProofRecord('weekly')),patch=await nativeProofEditPatch(initial,'none');
 for(const mutate of [r=>{delete r.taskRecurrenceHistoryV1.nativeRoots;r.taskRecurrenceHistoryV1.complete=true;},r=>{r.taskRecurrenceHistoryV1.nativeRoots[nativeProofId]='generated';},r=>{r.taskRecurrenceHistoryV1.protected[nativeProofId]=true;}]){
  const invalid=structuredClone(initial);mutate(invalid.rooms['room-a']);await reset(invalid);await deny(alice,patch);
 }
 // A legacy root is not admitted merely because a trusted global flag was set.
 const legacy=structuredClone(seed),room=legacy.rooms['room-a'];
 room.taskRecurrenceHistoryV1={version:1,complete:true};
 room.tasks.b={...structuredClone(newTask),id:'b',revision:2};
 const next={...structuredClone(newTask),id:'b',revision:3,updatedAt:now,recurrence:'daily',recurrenceRule:{...newTask.recurrenceRule,anchorDate:'2026-12-14',seriesId:'b'}};
 await reset(legacy);await deny(alice,{[rootPath+'tasks/b']:next,[rootSelfEdge('b')]:true});
}));
test('native root proof authority rejects malformed mode edits and missing or fabricated inverse edges',async()=>withRules(async({reset,alice,deny})=>{
 const initial=expectedNativeCreation(nativeProofSeed(),nativeProofRecord()),patch=await nativeProofEditPatch(initial,'daily'),next=patch[nativeProofTaskPath],edge=rootSelfEdge(nativeProofId);
 await reset(initial);
 for(const invalid of [{[nativeProofTaskPath]:next},{[edge]:true},{...patch,[rootPath+'taskRefsV1/a/tasks/'+nativeProofId+'/recurrenceSeriesId']:true},{...patch,[edge]:false},{...patch,[nativeProofTaskPath]:{...next,revision:1}},{...patch,[nativeProofTaskPath]:{...next,recurrence:'unknown'}},{...patch,[nativeProofTaskPath]:{...next,recurrenceRule:{...next.recurrenceRule,seriesId:'a'}}},{...patch,[nativeProofTaskPath]:{...next,recurrenceRule:{...next.recurrenceRule,generatedCount:1}}},{...patch,[nativeProofTaskPath]:{...next,recurrenceRule:{...next.recurrenceRule,interval:0}}},{...patch,[nativeProofTaskPath]:{...next,recurrenceRule:{...next.recurrenceRule,anchorDate:''}}},{...patch,[nativeProofTaskPath]:{...next,status:'\u5b8c\u4e86'}}])await deny(alice,invalid);
 const active=expectedNativeCreation(nativeProofSeed(),nativeProofRecord('weekly')),off=await nativeProofEditPatch(active,'none');await reset(active);
 await deny(alice,{[nativeProofTaskPath]:off[nativeProofTaskPath]});await deny(alice,{[edge]:null});
}));
test('native root proof authority preserves existing generation and workflow protections',async()=>withRules(async({reset,alice,deny})=>{
 const initial=expectedNativeCreation(nativeProofSeed(),nativeProofRecord('weekly')),patch=await nativeProofEditPatch(initial,'none');
 for(const mutate of [r=>{r.tasks[nativeProofId].recurrenceRule.generatedCount=1;},r=>{r.tasks[nativeProofId].nextRecurringTaskId='child';},r=>{r.tasks[nativeProofId].recurringParentId='a';},r=>{r.tasks[nativeProofId].operationId='old';},r=>{r.tasks[nativeProofId].status='\u5b8c\u4e86';},r=>{r.workflowSharedV1={existing:{value:true}};},r=>{r.taskRefsV1Meta.complete=false;},r=>{r.tasks.other={id:'other',revision:1,duplicateOf:nativeProofId};r.taskRefsV1[nativeProofId].tasks.other={duplicateOf:true};}]){
  const invalid=structuredClone(initial);mutate(invalid.rooms['room-a']);await reset(invalid);await deny(alice,patch);
 }
}));
test('native root proof authority atomically advances on first generation and survives descendant generation',async()=>withRules(async({reset,write,alice,deny,snapshot})=>{
 const {planFormalRecurringCompletion,commitFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 for(const implicit of [false,true]){
  const initial=nativeProofSeed(),task=nativeProofRecord('weekly',implicit);await reset(initial);await assertSucceeds(write(await nativeProofCreatePatch(task)));
  const expected=expectedNativeCreation(initial,task),stale=await nativeProofEditPatch(expected,'none');let parent=task;
  for(const day of ['2026-12-21','2026-12-28']){
   const intent=successorIntent(parent,day),planned=planFormalRecurringCompletion(intent);assert.equal(planned.ok,true,JSON.stringify(planned));
   if(parent.id===nativeProofId){
    const partial={...planned.patch};delete partial[nativeProofPath];await deny(alice,partial,'first generation without proof advancement');
    await deny(alice,{[nativeProofPath]:'generated'},'proof advancement without generation');
   }else assert.equal(Object.hasOwn(planned.patch,nativeProofPath),false);
   const result=await commitFormalRecurringCompletion({...intent,db:alice,available:()=>true,firebaseModules:{ref,update}});assert.equal(result.committed,true);
   applyExpectedSuccessor(expected,intent);expected.rooms['room-a'].taskRecurrenceHistoryV1.nativeRoots[nativeProofId]='generated';
   assert.deepEqual(await snapshot(),expected);
   if(parent.id===nativeProofId){await deny(alice,stale);await deny(alice,{...stale,[nativeProofTaskPath]:{...stale[nativeProofTaskPath],revision:intent.completedParent.revision+1}});}
   parent=intent.child;
  }
  await deny(alice,{[nativeProofPath]:'unused'},'reset generated proof');await deny(alice,{[nativeProofPath]:null},'remove generated proof');
 }
}));
test('native root proof authority preserves proof through independent deletion and refuses reuse',async()=>withRules(async({reset,write,alice,deny,snapshot})=>{
 const initial=nativeProofSeed(),task=nativeProofRecord(),creation=await nativeProofCreatePatch(task);
 await reset(initial);await assertSucceeds(write(creation));const before=await snapshot();
 await assertSucceeds(write(planPatch(before.rooms['room-a'],nativeProofId)));
 const after=await snapshot(),room=after.rooms['room-a'];
 assert.equal(room.tasks[nativeProofId],undefined);assert.equal(room.taskDeletionV1[nativeProofId].taskRevision,1);
 assert.equal(room.taskRecurrenceHistoryV1.nativeRoots[nativeProofId],'unused');
 await deny(alice,creation,'reuse deleted identity');await deny(alice,{[nativeProofPath]:null},'erase proof after deletion');
}));

// A series can be removed only as a closed set. Reuse the existing task
// receipts, start/knowledge cleanup and related-schedule unlink protocol.
function wholeSeriesFixture(implicit=false,native=false){
 let initial,parent;
 if(native){
  parent=nativeProofRecord('weekly',implicit);
  initial=expectedNativeCreation(nativeProofSeed(),parent);
 }else ({initial,parent}=successorFixture(implicit));
 const room=initial.rooms['room-a'],rootId=parent.id,ids=[rootId];
 for(const date of ['2026-12-21','2026-12-28']){
  const intent=successorIntent(parent,date);applyExpectedSuccessor(initial,intent);parent=intent.child;ids.push(parent.id);
 }
 if(native)room.taskRecurrenceHistoryV1.nativeRoots[rootId]='generated';
 const middle=ids[1];
 room.tasks[rootId].knowledgeId='series-guide';
 room.knowledge['series-guide']={...guide,id:'series-guide',taskId:rootId};
 room.schedules['series-schedule']=schedule('series-schedule',middle);
 room.taskRefsV1[middle].schedules={'series-schedule':true};
 room.taskStarts[middle]=structuredClone(startRow);
 const selection=captureRecurringDelete('task',room,middle);
 assert.ok(selection);assert.deepEqual(selection.memberIds,ids);
 return {initial,ids,selection};
}
function wholeSeriesPatch(f){
 const result=prepareScopedSeriesDelete({scope,roomId:scope.roomId,root:projectRoom(f.initial.rooms['room-a']),confirmationBases:f.ids.map(id=>f.selection.deleteBases[id]),now});
 assert.equal(result.ok,true,JSON.stringify(result));
 return Object.fromEntries(Object.entries(result.updates).map(([path,value])=>[rootPath+path,value]));
}
function wholeSeriesExpected(f){
 const expected=structuredClone(f.initial),room=expected.rooms['room-a'],rootId=f.ids[0],middle=f.ids[1];
 room.taskDeletionV1??={};
 for(const id of f.ids){
  room.taskDeletionV1[id]={actorUid:'alice',deletedBy:'Alice',deletedAt:now,taskRevision:room.tasks[id].revision,
   startRevision:id===middle?2:0,knowledgeId:id===rootId?'series-guide':'',knowledgeRevision:id===rootId?3:0};
  delete room.tasks[id];delete room.taskRefsV1[id];
 }
 delete room.taskStarts[middle];delete room.knowledge['series-guide'];
 room.knowledgeDeletionV1={'series-guide':{knowledgeRevision:3,taskId:rootId,taskRevision:f.initial.rooms['room-a'].tasks[rootId].revision,deletedBy:'Alice',deletedAt:now}};
 room.schedules['series-schedule']={...room.schedules['series-schedule'],relatedTaskId:'',revision:4,updatedAt:now,updatedBy:'Alice'};
 return expected;
}
test('whole series deletion authority commits closed explicit, implicit and native chains and preserves all unrelated data',async()=>withRules(async({alice,reset,snapshot})=>{
 for(const [implicit,native] of [[false,false],[true,false],[false,true],[true,true]]){
  const f=wholeSeriesFixture(implicit,native);await reset(f.initial);
  const result=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection:f.selection,now,firebaseModules:{ref,get,update}});
  assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.committed,true);assert.deepEqual(result.deletedIds,f.ids);assert.equal(result.createdTaskId,'');
  assert.deepEqual(await snapshot(),wholeSeriesExpected(f));
 }
}));
test('whole series deletion authority denies omitted leaves, partial chains, stale records, outside links and unauthorized writers',async()=>withRules(async({alice,who,reset,deny})=>{
 const f=wholeSeriesFixture(false,true),patch=wholeSeriesPatch(f);
 await reset(f.initial);
 for(const path of Object.keys(patch)){const incomplete={...patch};delete incomplete[path];await deny(alice,incomplete,'omitted '+path);}
 const rootId=f.ids[0],middle=f.ids[1];
 await deny(alice,{[rootPath+'taskRefsV1/'+rootId+'/tasks/'+middle+'/recurringParentId']:null});
 for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false})])await deny(actor,patch);
 for(const mutate of [
  room=>room.tasks[middle].revision++,
  room=>room.schedules['series-schedule'].revision++,
  room=>room.taskStarts[middle].revision++,
  room=>room.knowledge['series-guide'].revision++,
  room=>{room.tasks.b.recurringParentId=middle;(room.taskRefsV1[middle].tasks.b??={}).recurringParentId=true;},
  room=>{room.workflowSharedV1={active:{present:true}};},
  room=>{room.taskRefsV1Meta.complete=false;}
 ]){
  const changed=structuredClone(f.initial);mutate(changed.rooms['room-a']);await reset(changed);await deny(alice,patch);
 }
}));
test('whole series deletion authority preserves permanent proof and prevents deleted identity reuse',async()=>withRules(async({alice,reset,write,deny,snapshot})=>{
 const f=wholeSeriesFixture(false,true),patch=wholeSeriesPatch(f),id=f.ids[0],proof=rootPath+'taskRecurrenceHistoryV1/nativeRoots/'+id;
 await reset(f.initial);await deny(alice,{...patch,[proof]:null});await deny(alice,{...patch,[proof]:'unused'});
 await assertSucceeds(write(patch));assert.deepEqual(await snapshot(),wholeSeriesExpected(f));
 await deny(alice,{[rootPath+'tasks/'+id]:nativeProofRecord('weekly'),[proof]:'unused',[rootSelfEdge(id)]:true});
}));

// New proof only: existing complete deletion authority stays closed. The
// optional receipt field records the old canonical series identity and is
// immutable; it does not yet authorize dangling references or partial deletes.
test('recurrence receipt authority binds explicit implicit and native series identity on deletion',async()=>withRules(async({alice,reset,write,deny,snapshot})=>{
 for(const [implicit,native] of [[false,false],[true,false],[false,true],[true,true]]){
  const f=wholeSeriesFixture(implicit,native),patch=wholeSeriesPatch(f),series=f.ids[0];
  for(const id of f.ids){const path=rootPath+'taskDeletionV1/'+id;patch[path]={...patch[path],recurrenceSeriesId:series};}
  const path=rootPath+'taskDeletionV1/'+series;
  await reset(f.initial);
  for(const wrong of ['wrong','',123,'__proto__']){
   await deny(alice,{...patch,[path]:{...patch[path],recurrenceSeriesId:wrong}},'forged series receipt');
  }
  await deny(alice,{[path]:patch[path]},'receipt without deletion');
  await assertSucceeds(write(patch));
  const expected=wholeSeriesExpected(f);
  for(const id of f.ids)expected.rooms['room-a'].taskDeletionV1[id].recurrenceSeriesId=series;
  assert.deepEqual(await snapshot(),expected);
  await deny(alice,{[path+'/recurrenceSeriesId']:'wrong'},'rewrite receipt proof');
  await deny(alice,{[path+'/recurrenceSeriesId']:null},'erase receipt proof');
 }
}));
test('recurrence receipt authority rejects ordinary task proof and client mutation of offline duplicate guard',async()=>withRules(async({alice,reset,deny})=>{
 const initial=structuredClone(seed),room=initial.rooms['room-a'];
 room.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true,partialDeleteProtected:{b:true}};
 await reset(initial);
 await deny(alice,{...complete,[taskFencePath]:{...complete[taskFencePath],recurrenceSeriesId:'a'}},'ordinary task has no series');
 for(const patch of [
  {[rootPath+'taskRecurrenceHistoryV1/partialDeleteGuardComplete']:false},
  {[rootPath+'taskRecurrenceHistoryV1/partialDeleteProtected/b']:null},
  {[rootPath+'taskRecurrenceHistoryV1/partialDeleteProtected/a']:true},
  {[rootPath+'tasks/fresh']:{...newTask,duplicateOf:'a'},[rootPath+'taskRefsV1/a/duplicates/fresh']:true}
 ])await deny(alice,patch);
}));

function partialAuthorityFixture(){
 const f=wholeSeriesFixture(false,true);
 f.initial.rooms['room-a'].taskRecurrenceHistoryV1.partialDeleteGuardComplete=true;
 return f;
}
async function partialAuthorityPatch(f,selectedId,deleteScope){
 const room=f.initial.rooms['room-a'],selection=captureRecurringDelete('task',room,selectedId);
 const {recurringDeleteTargets}=await import('../recurrence-series-v354.js');
 const {prepareScopedPartialSeriesDelete}=await import('../task-delete-v134.js');
 const result=prepareScopedPartialSeriesDelete({scope,roomId:scope.roomId,root:projectRoom(room),selectedId,
  confirmationBases:recurringDeleteTargets(selection,deleteScope).map(id=>selection.deleteBases[id]),now});
 assert.equal(result.ok,true,JSON.stringify(result));
 return {selection,patch:Object.fromEntries(Object.entries(result.updates).map(([path,value])=>[rootPath+path,value]))};
}
test('partial recurrence authority deletes suffix atomically and preserves the preceding task and reference',async()=>withRules(async({alice,who,reset,deny,snapshot})=>{
 const f=partialAuthorityFixture(),[root,middle,leaf]=f.ids,{selection,patch}=await partialAuthorityPatch(f,middle,'following');
 await reset(f.initial);
 for(const path of Object.keys(patch)){const incomplete={...patch};delete incomplete[path];await deny(alice,incomplete,'omit '+path);}
 for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
 for(const change of [r=>delete r.taskRecurrenceHistoryV1.partialDeleteGuardComplete,r=>{r.taskRecurrenceHistoryV1.partialDeleteProtected={[middle]:true};},r=>{r.tasks[middle].revision++;}]){
  const invalid=structuredClone(f.initial);change(invalid.rooms['room-a']);await reset(invalid);await deny(alice,patch);
 }
 await reset(f.initial);
 const result=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection,deleteScope:'following',now,firebaseModules:{ref,get,update}});
 assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.deletedIds,[middle,leaf]);
 const room=(await snapshot()).rooms['room-a'],before=f.initial.rooms['room-a'];
 assert.deepEqual(room.tasks[root],before.tasks[root]);assert.deepEqual(room.tasks.b,before.tasks.b);
 assert.equal(room.tasks[middle],undefined);assert.equal(room.tasks[leaf],undefined);
 assert.deepEqual(room.taskRefsV1[middle],{tasks:{[root]:{nextRecurringTaskId:true}}});
 assert.equal(room.taskDeletionV1[middle].recurrenceSeriesId,root);
 assert.equal(room.schedules['series-schedule'].relatedTaskId,'');
 assert.deepEqual(room.schedules.u,before.schedules.u);
 assert.deepEqual(room.taskRecurrenceHistoryV1,before.taskRecurrenceHistoryV1);
}));
test('partial recurrence authority removes generated root and permits existing descendant completion with historical series identity',async()=>withRules(async({alice,reset,deny,snapshot,write})=>{
 const f=partialAuthorityFixture(),[root,middle,leaf]=f.ids,{selection,patch}=await partialAuthorityPatch(f,root,'one');
 await reset(f.initial);
 await deny(alice,{...patch,[rootPath+'taskRefsV1/'+root+'/tasks/'+middle+'/recurringParentId']:null},'remove surviving edge');
 const result=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection,deleteScope:'one',now,firebaseModules:{ref,get,update}});
 assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.deletedIds,[root]);
 const after=(await snapshot()).rooms['room-a'],before=f.initial.rooms['room-a'];
 assert.equal(after.tasks[root],undefined);assert.deepEqual(after.tasks[middle],before.tasks[middle]);assert.deepEqual(after.tasks[leaf],before.tasks[leaf]);
 assert.equal(after.taskRefsV1[root].tasks[middle].recurringParentId,true);
 assert.equal(after.taskRefsV1[root].tasks[middle].recurrenceSeriesId,true);
 assert.equal(after.taskDeletionV1[root].recurrenceSeriesId,root);
 assert.equal(after.knowledge['series-guide'],undefined);
 const {planFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 const intent=successorIntent(after.tasks[leaf],'2027-01-04'),planned=planFormalRecurringCompletion(intent);
 assert.equal(planned.ok,true,JSON.stringify(planned));
 const edge=rootPath+'taskRefsV1/'+root+'/tasks/'+intent.child.id+'/recurrenceSeriesId';
 const missing={...planned.patch};delete missing[edge];await deny(alice,missing,'missing historical series edge');
 await assertSucceeds(write(planned.patch));
 const final=(await snapshot()).rooms['room-a'];assert.equal(final.taskRefsV1[root].tasks[intent.child.id].recurrenceSeriesId,true);
 assert.equal(final.tasks[intent.child.id].recurrenceRule.seriesId,root);
 assert.deepEqual(final.taskDeletionV1[root],after.taskDeletionV1[root]);
}));

// New skip authority: a pending occurrence is removed and exactly one
// canonical successor is created. The deleted parent's outgoing edge is absent.
test('skip recurrence authority binds the successor and native proof atomically',async()=>withRules(async({alice,who,reset,deny,snapshot,write})=>{
 const {prepareScopedPartialSeriesDelete}=await import('../task-delete-v134.js');
 const {planFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 for(const [native,implicit] of [[false,false],[false,true],[true,false],[true,true]]){
  const parent=native?nativeProofRecord('weekly',implicit):successorFixture(implicit).parent;
  const initial=native?expectedNativeCreation(nativeProofSeed(),parent):successorFixture(implicit).initial;
  const room=initial.rooms['room-a'];
  room.taskRecurrenceHistoryV1??={version:1,complete:false};
  room.taskRecurrenceHistoryV1.partialDeleteGuardComplete=true;
  const selection=captureRecurringDelete('task',room,parent.id),intent=successorIntent(parent,'2026-12-21'),child=intent.child;
  const planned=prepareScopedPartialSeriesDelete({scope,roomId:scope.roomId,root:projectRoom(room),selectedId:parent.id,
   confirmationBases:[selection.deleteBases[parent.id]],now,successor:child});
  assert.equal(planned.ok,true,JSON.stringify(planned));
  const patch=Object.fromEntries(Object.entries(planned.updates).map(([path,value])=>[rootPath+path,value]));
  const receipt=rootPath+'taskDeletionV1/'+parent.id,childPath=rootPath+'tasks/'+child.id;
  await reset(initial);
  for(const path of Object.keys(patch)){const incomplete={...patch};delete incomplete[path];await deny(alice,incomplete,'omit '+path);}
  const noSuccessor={...patch[receipt]};delete noSuccessor.successorId;
  await deny(alice,{...patch,[receipt]:noSuccessor},'missing successor identity');
  await deny(alice,{...patch,[receipt]:{...patch[receipt],successorId:'forged'}},'forged successor identity');
  await deny(alice,{...patch,[childPath]:{...child,recurrenceRule:{...child.recurrenceRule,generatedCount:99}}},'invalid counter');
  await deny(alice,{...patch,[rootPath+'taskRefsV1/'+child.id+'/tasks/'+parent.id+'/nextRecurringTaskId']:true},'deleted parent edge');
  for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
  const result=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,
   selection,deleteScope:'one',allowSuccessor:true,makeNextTask:()=>({id:child.id,task:child}),now,firebaseModules:{ref,get,update}});
  assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.deletedIds,[parent.id]);assert.equal(result.createdTaskId,child.id);
  const after=(await snapshot()).rooms['room-a'];
  assert.equal(after.tasks[parent.id],undefined);assert.deepEqual(after.tasks[child.id],child);
  assert.equal(after.taskDeletionV1[parent.id].successorId,child.id);
  assert.deepEqual(after.taskRefsV1[parent.id],{tasks:{[child.id]:{recurringParentId:true,recurrenceSeriesId:true}}});
  assert.equal(after.taskRefsV1[child.id],undefined);
  if(native)assert.equal(after.taskRecurrenceHistoryV1.nativeRoots[parent.id],'generated');
  await deny(alice,patch,'retry cannot reuse deleted parent');
  const following=successorIntent(after.tasks[child.id],'2026-12-28'),next=planFormalRecurringCompletion(following);
  assert.equal(next.ok,true,JSON.stringify(next));await assertSucceeds(write(next.patch));
  const final=(await snapshot()).rooms['room-a'];assert.equal(final.tasks[following.child.id].recurrenceRule.seriesId,parent.id);
  assert.deepEqual(final.taskDeletionV1[parent.id],after.taskDeletionV1[parent.id]);
 }
}));

test('established recurrence mode authority preserves series and historical occurrence',async()=>withRules(async({alice,who,reset,deny,snapshot,write})=>{
 const {commitFormalRecurringRootEdit,planFormalRecurringRootEdit,planFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 for(const [legacy,implicit] of [[true,false],[true,true],[false,false],[false,true]]){
  const f=legacy?successorFixture(implicit):wholeSeriesFixture(implicit,true);
  const initial=f.initial,room=initial.rooms['room-a'],id=legacy?f.parent.id:f.ids.at(-1),old=room.tasks[id];
  const nextTask={...old,revision:old.revision+1,updatedAt:now,updatedBy:'Alice',recurrence:'daily',
   recurrenceRule:{...old.recurrenceRule,interval:2,selectedDates:[]}};
  const input={scope,roomId:scope.roomId,root:projectRoom(room),id,expectedRevision:old.revision,now,
   recurrence:nextTask.recurrence,recurrenceRule:nextTask.recurrenceRule,nextTask};
  const planned=planFormalRecurringRootEdit(input);assert.equal(planned.ok,true,JSON.stringify(planned));
  const path=rootPath+'tasks/'+id,patch=planned.patch;
  assert.deepEqual(Object.keys(patch),[path]);
  await reset(initial);
  for(const rule of [{seriesId:'foreign'},{generatedCount:99},{occurrenceDate:'2025-01-01'}])
   await deny(alice,{[path]:{...patch[path],recurrenceRule:{...patch[path].recurrenceRule,...rule}}},'changed series identity or history');
  await deny(alice,{[path]:{...patch[path],status:'完了'}},'status change');
  for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
  const committed=await commitFormalRecurringRootEdit({scope,roomId:scope.roomId,db:alice,available:()=>true,tasks:room.tasks,schedules:room.schedules,id,expectedRevision:old.revision,nextTask,now,firebaseModules:{ref,get,update}});
  assert.equal(committed.committed,true);
  const after=await snapshot(),expected=structuredClone(initial);
  expected.rooms['room-a'].tasks[id]=structuredClone(patch[path]);delete expected.rooms['room-a'].tasks[id].recurrenceRule.selectedDates;
  assert.deepEqual(after,expected);
  const saved=after.rooms['room-a'].tasks[id],intent=successorIntent(saved,'2027-01-04'),completion=planFormalRecurringCompletion(intent);
  assert.equal(completion.ok,true,JSON.stringify(completion));await assertSucceeds(write(completion.patch));
  const final=(await snapshot()).rooms['room-a'];assert.equal(final.tasks[intent.child.id].recurrence,saved.recurrence);
  assert.equal(final.tasks[intent.child.id].recurrenceRule.generatedCount,old.recurrenceRule.generatedCount+1);
 }
}));

// Exact adopted candidate: the receipt must enforce the same scoped fence as
// the actual client planners, not an in-memory variant of the deployed file.
test('relation scoped recurrence deletion authority uses actual candidate and skip writer',async()=>withRules(async({env,alice,who,reset,deny,snapshot,write})=>{
 const {initial,parent}=successorFixture(false),room=initial.rooms['room-a'];
 room.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true};
 const selection=captureRecurringDelete('task',room,parent.id),child=successorIntent(parent,'2026-12-21').child;
 const planned=prepareScopedPartialSeriesDelete({scope,roomId:scope.roomId,root:projectRoom(room),selectedId:parent.id,
  confirmationBases:[selection.deleteBases[parent.id]],now,successor:child});
 assert.equal(planned.ok,true,JSON.stringify(planned));
 const patch=Object.fromEntries(Object.entries(planned.updates).map(([path,value])=>[rootPath+path,value]));
 const shared=room.workflowSharedV1={relations:{a:{b:true},b:{a:true}},relationRevision:1};
 room.workflowRelationRevisionV1={revision:1,taskId:'a',peerId:'b',linked:true,empty:false};
 room.workflowRelationGuardV1=true; // Trusted frozen migration projection, independently tested offline.
 initial.boardAccessV1['room-a'].admin=memberRow('admin');
 await reset(initial);
 for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
 const guardPath=rootPath+'workflowRelationGuardV1';
 for(const actor of [alice,who('admin')]){
  assert.equal((await assertSucceeds(get(ref(actor,guardPath)))).val(),true);
  for(const value of [false,null,'true',true])await deny(actor,{[guardPath]:value},'client cannot change or recreate migration witness');
 }
 for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false}),env.unauthenticatedContext().database()])await assertFails(get(ref(actor,guardPath)));

 for(const mutate of [
  r=>delete r.workflowRelationGuardV1,
  r=>r.workflowRelationGuardV1=false,
  r=>r.workflowSharedV1.dependencies={a:{b:true}},
  r=>r.workflowSharedV1.archives={[parent.id]:{archivedAt:20,archivedBy:'Alice',reason:'manual'}},
  r=>r.workflowSharedV1.duplicates={[parent.id]:{targetId:'b',mergedAt:20,mergedBy:'Alice'}},
  r=>{r.workflowSharedV1.relations[parent.id]={a:true};r.workflowSharedV1.relations.a[parent.id]=true;}
 ]){
  const alternate=structuredClone(initial);mutate(alternate.rooms['room-a']);await reset(alternate);
  await deny(alice,patch,'missing proof, another workflow family, or linked deletion target');
  const rejected=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection,deleteScope:'one',allowSuccessor:true,makeNextTask:()=>({id:child.id,task:child}),now,firebaseModules:{ref,get,update}});
  assert.equal(rejected.ok,false,JSON.stringify(rejected));assert.equal(rejected.error,'workflow-protected');assert.deepEqual(await snapshot(),alternate);
 }
 const edge=(from,to)=>rootPath+'workflowSharedV1/relations/'+from+'/'+to;
 const link={
  [edge(parent.id,'a')]:true,[edge('a',parent.id)]:true,
  [rootPath+'workflowRelationRevisionV1']:{revision:2,taskId:parent.id,peerId:'a',linked:true,empty:false},
  [rootPath+'workflowSharedV1/relationRevision']:2
 };
 await reset(initial);
 await deny(alice,{...patch,...link},'new relation to deleted task');
 const committed=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection,deleteScope:'one',allowSuccessor:true,makeNextTask:()=>({id:child.id,task:child}),now,firebaseModules:{ref,get,update}});
 assert.equal(committed.ok,true,JSON.stringify(committed));assert.equal(committed.createdTaskId,child.id);
 const saved=await snapshot(),after=saved.rooms['room-a'];
 assert.deepEqual(after.workflowSharedV1,shared);
 assert.deepEqual(after.workflowRelationRevisionV1,room.workflowRelationRevisionV1);
 assert.equal(after.workflowRelationGuardV1,true);
 assert.equal(after.tasks[parent.id],undefined);assert.deepEqual(after.tasks[child.id],child);
 assert.deepEqual(after.taskRefsV1[parent.id],{tasks:{[child.id]:{recurringParentId:true,recurrenceSeriesId:true}}});
 assert.equal(after.taskDeletionV1[parent.id].successorId,child.id);
 assert.deepEqual(after.tasks.a,room.tasks.a);assert.deepEqual(after.tasks.b,room.tasks.b);
 assert.deepEqual(saved.rooms['room-b'],initial.rooms['room-b']);assert.deepEqual(saved.boardPrivateV1,initial.boardPrivateV1);
 await deny(alice,link,'deleted target cannot be related');
 await reset(initial);
 const results=await Promise.allSettled([write(patch),update(ref(who('alice')),link)]);
 assert.equal(results.filter(v=>v.status==='fulfilled').length,1,'Exactly one conflicting write must commit');
 const final=(await snapshot()).rooms['room-a'];
 assert.equal(Boolean(final.tasks[parent.id]),Boolean(final.workflowSharedV1.relations[parent.id]?.a));
 assert.notEqual(Boolean(final.tasks[parent.id]),Boolean(final.tasks[child.id]));
}));


function addUnrelatedRelations(initial){
 const room=initial.rooms['room-a'];
 room.tasks['relation-a']=task('relation-a');room.tasks['relation-b']=task('relation-b');
 room.taskRefsV1Meta.initialTaskCount+=2;
 room.workflowSharedV1={relations:{'relation-a':{'relation-b':true},'relation-b':{'relation-a':true}},relationRevision:1};
 room.workflowRelationRevisionV1={revision:1,taskId:'relation-a',peerId:'relation-b',linked:true,empty:false};
 room.workflowRelationGuardV1=true;
 return room;
}
test('relation scoped recurrence deletion authority retains ordinary and whole series atomic writers',async()=>withRules(async({alice,reset,snapshot,deny})=>{
 const initial=structuredClone(seed),room=addUnrelatedRelations(initial);
 await reset(initial);
 const common={scope,roomId:scope.roomId,db:alice,available:()=>true,now,firebaseModules:{ref,get,update}};
 const result=await commitFormalTaskDelete({...common,confirmationBase:captureDeleteBaseFromRoot('a',room)});
 assert.equal(result.ok,true,JSON.stringify(result));
 const expected=expectedAfter();const expectedRoom=expected.rooms['room-a'];
 for(const key of ['workflowSharedV1','workflowRelationRevisionV1','workflowRelationGuardV1','taskRefsV1Meta'])expectedRoom[key]=structuredClone(room[key]);
 expectedRoom.tasks['relation-a']=room.tasks['relation-a'];expectedRoom.tasks['relation-b']=room.tasks['relation-b'];
 assert.deepEqual(await snapshot(),expected);
 const blocked=await commitFormalTaskBulkDelete({...common,confirmationBases:['b','relation-a'].map(id=>captureDeleteBaseFromRoot(id,expectedRoom))});
 assert.equal(blocked.error,'workflow-protected');assert.deepEqual(await snapshot(),expected);
 const f=wholeSeriesFixture(false,true);addUnrelatedRelations(f.initial);await reset(f.initial);
 const patch=wholeSeriesPatch(f),middle=f.ids[1],linked=structuredClone(f.initial),linkedRoom=linked.rooms['room-a'];
 linkedRoom.workflowSharedV1.relations[middle]={'relation-a':true};
 linkedRoom.workflowSharedV1.relations['relation-a'][middle]=true;
 await reset(linked);await deny(alice,patch,'one linked series member fences entire series');
 const fail=await commitFormalTaskSeriesDelete({...common,selection:f.selection});
 assert.equal(fail.error,'workflow-protected');assert.deepEqual(await snapshot(),linked);
 await reset(f.initial);
 const whole=await commitFormalTaskSeriesDelete({...common,selection:f.selection});
 assert.equal(whole.ok,true,JSON.stringify(whole));assert.deepEqual(whole.deletedIds,f.ids);
 assert.deepEqual(await snapshot(),wholeSeriesExpected(f));
}));
test('relation scoped recurrence deletion authority preserves unrelated pairs in partial suffix and occurrence deletion',async()=>withRules(async({alice,reset,snapshot,deny})=>{
 for(const deleteScope of ['following','one']){
  const f=partialAuthorityFixture(),before=addUnrelatedRelations(f.initial),selected=deleteScope==='following'?f.ids[1]:f.ids[0];
  const {selection,patch}=await partialAuthorityPatch(f,selected,deleteScope);
  await reset(f.initial);
  const linked=structuredClone(f.initial),room=linked.rooms['room-a'];
  room.workflowSharedV1.relations[selected]={'relation-a':true};room.workflowSharedV1.relations['relation-a'][selected]=true;
  await reset(linked);await deny(alice,patch,'linked selection cannot disappear');
  await reset(f.initial);
  const committed=await commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection,deleteScope,now,firebaseModules:{ref,get,update}});
  assert.equal(committed.ok,true,JSON.stringify(committed));
  const after=await snapshot(),expected=structuredClone(f.initial);
  for(const [path,value] of Object.entries(patch)){
   const parts=path.split('/');let parent=expected;
   for(const key of parts.slice(0,-1))parent=parent[key]??=(Object.create(null));
   if(value===null)delete parent[parts.at(-1)];else parent[parts.at(-1)]=structuredClone(value);
  }
  // RTDB omits empty maps. Check the exact entire final database, not just
  // counts or returned local state.
  const canonical=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,canonical(v)]).filter(([,v])=>!(v&&typeof v==='object'&&!Array.isArray(v)&&!Object.keys(v).length))):value;
  assert.deepEqual(after,canonical(expected));
  assert.deepEqual(after.rooms['room-a'].workflowSharedV1,before.workflowSharedV1);
 }
}));


test('relation scoped recurrence mode edit authority preserves unrelated pairs and established history',async()=>withRules(async({alice,who,reset,deny,snapshot,write})=>{
 const {commitFormalRecurringRootEdit,planFormalRecurringRootEdit,planFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 for(const kind of ['legacy-implicit','established-child','native-unused']){
  const f=kind==='legacy-implicit'?successorFixture(true):kind==='established-child'?wholeSeriesFixture(false,true):
   {initial:expectedNativeCreation(nativeProofSeed(),nativeProofRecord())};
  const initial=f.initial,room=addUnrelatedRelations(initial),id=kind==='legacy-implicit'?f.parent.id:kind==='established-child'?f.ids.at(-1):nativeProofId;
  const old=room.tasks[id],mode='daily',rule={...old.recurrenceRule,interval:2,
   ...(kind==='native-unused'?{anchorDate:'2026-12-14',seriesId:id}:{}),selectedDates:[]};
  const nextTask={...old,revision:old.revision+1,updatedAt:now,updatedBy:'Alice',recurrence:mode,recurrenceRule:rule};
  const input={scope,roomId:scope.roomId,root:projectRoom(room),id,expectedRevision:old.revision,now,
   recurrence:mode,recurrenceRule:rule,nextTask};
  const planned=planFormalRecurringRootEdit(input);assert.equal(planned.ok,true,JSON.stringify(planned));
  const patch=planned.patch,path=rootPath+'tasks/'+id;
  for(const mutate of [
   r=>delete r.workflowRelationGuardV1,
   r=>r.workflowRelationGuardV1=false,
   r=>r.workflowSharedV1.dependencies={'relation-a':{'relation-b':true}},
   r=>r.workflowSharedV1.archives={[id]:{archivedAt:20,archivedBy:'Alice',reason:'manual'}},
   r=>r.workflowSharedV1.duplicates={[id]:{targetId:'relation-b',mergedAt:20,mergedBy:'Alice'}},
   r=>{r.workflowSharedV1.relations[id]={'relation-a':true};r.workflowSharedV1.relations['relation-a'][id]=true;}
  ]){
   const alternative=structuredClone(initial);mutate(alternative.rooms['room-a']);await reset(alternative);
   await deny(alice,patch,'guard missing, other workflow or linked target');
   assert.equal(planFormalRecurringRootEdit({...input,root:projectRoom(alternative.rooms['room-a'])}).error,'workflow-protected');
  }
  await reset(initial);
  for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
  const link={
   [rootPath+'workflowSharedV1/relations/'+id+'/relation-a']:true,
   [rootPath+'workflowSharedV1/relations/relation-a/'+id]:true,
   [rootPath+'workflowRelationRevisionV1']:{revision:2,taskId:id,peerId:'relation-a',linked:true,empty:false},
   [rootPath+'workflowSharedV1/relationRevision']:2
  };
  await deny(alice,{...patch,...link},'cannot create a new relation in the same mode edit');
  if(kind!=='native-unused')for(const bad of [{seriesId:'foreign'},{generatedCount:999},{occurrenceDate:'2025-01-01'}])
   await deny(alice,{...patch,[path]:{...patch[path],recurrenceRule:{...patch[path].recurrenceRule,...bad}}});
  if(kind==='native-unused')await deny(alice,{[path]:patch[path]},'cannot omit new recurrence identity edge');
  const committed=await commitFormalRecurringRootEdit({scope,roomId:scope.roomId,db:alice,available:()=>true,tasks:room.tasks,schedules:room.schedules,id,expectedRevision:old.revision,nextTask,now,firebaseModules:{ref,get,update}});
  assert.equal(committed.committed,true);
  const expected=structuredClone(initial),saved=expected.rooms['room-a'];saved.tasks[id]=structuredClone(patch[path]);delete saved.tasks[id].recurrenceRule.selectedDates;
  if(kind==='native-unused')saved.taskRefsV1[id]={tasks:{[id]:{recurrenceSeriesId:true}}};
  assert.deepEqual(await snapshot(),expected);
  if(kind==='native-unused'){
   const disabled=await nativeProofEditPatch(expected,'none');
   const next={...disabled[nativeProofTaskPath],recurrenceRule:{...disabled[nativeProofTaskPath].recurrenceRule,selectedDates:[]}};
   const off=await commitFormalRecurringRootEdit({scope,roomId:scope.roomId,db:alice,available:()=>true,tasks:saved.tasks,schedules:saved.schedules,id,expectedRevision:saved.tasks[id].revision,nextTask:next,now,firebaseModules:{ref,get,update}});
   assert.equal(off.committed,true);assert.deepEqual(await snapshot(),expectedNativeEdit(expected,disabled));
  }else{
   const intent=successorIntent(saved.tasks[id],'2027-01-04'),completion=planFormalRecurringCompletion(intent);
   assert.equal(completion.ok,true,JSON.stringify(completion));await assertSucceeds(write(completion.patch));
   const final=(await snapshot()).rooms['room-a'];
   assert.equal(final.tasks[intent.child.id].recurrence,saved.tasks[id].recurrence);
   assert.equal(final.tasks[intent.child.id].recurrenceRule.generatedCount,old.recurrenceRule.generatedCount+1);
   assert.deepEqual(final.workflowSharedV1,saved.workflowSharedV1);
   assert.deepEqual(final.workflowRelationRevisionV1,saved.workflowRelationRevisionV1);
  }
 }
}));

// Dependency proof gives a bounded incoming lookup but only a validated
// migration seed or the adopted atomic writer establishes its completeness.
function seedDependencyCertificate(room,graph,certificate){
 room.workflowSharedV1.dependencies=graph;room.workflowSharedV1.dependencyRevision=0;
 room.workflowDependencyRevisionV1={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
 room.workflowDependencyOrderV1={b:certificate(graph)};
}
function expectedFromPatch(before,patch){
 const expected=structuredClone(before);
 for(const [path,value] of Object.entries(patch)){
  const parts=path.split('/');let parent=expected;
  for(const key of parts.slice(0,-1))parent=parent[key]??={};
  if(value===null)delete parent[parts.at(-1)];else parent[parts.at(-1)]=structuredClone(value);
 }
 const canonical=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,canonical(v)]).filter(([,v])=>!(v&&typeof v==='object'&&!Array.isArray(v)&&!Object.keys(v).length))):value;
 return canonical(expected);
}
test('dependency scoped recurrence deletion authority skips an unrelated occurrence and denies incoming outgoing and forged proofs',async()=>withRules(async({alice,who,reset,deny,snapshot,write})=>{
 const {buildWorkflowDependencyOrder:certificate,planWorkflowDependencyUpdate}=await import('../board-workflow-scope-v1.mjs');
 const {initial,parent}=successorFixture(false),room=addUnrelatedRelations(initial);
 room.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true};
 const graph={'relation-a':{'relation-b':true}};
 seedDependencyCertificate(room,structuredClone(graph),certificate);
 const selection=captureRecurringDelete('task',room,parent.id),child=successorIntent(parent,'2026-12-21').child;
 const planned=prepareScopedPartialSeriesDelete({scope,roomId:scope.roomId,root:projectRoom(room),selectedId:parent.id,
  confirmationBases:[selection.deleteBases[parent.id]],now,successor:child});
 assert.equal(planned.ok,true,JSON.stringify(planned));
 const patch=Object.fromEntries(Object.entries(planned.updates).map(([key,value])=>[rootPath+key,value]));
 const command=()=>commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:alice,available:()=>true,selection,deleteScope:'one',allowSuccessor:true,makeNextTask:()=>({id:child.id,task:child}),now,firebaseModules:{ref,get,update}});
 await reset(initial);
 for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
 for(const change of [
  r=>delete r.workflowRelationGuardV1,
  r=>delete r.workflowSharedV1.dependencyRevision,
  r=>delete r.workflowDependencyRevisionV1,
  r=>delete r.workflowDependencyOrderV1,
  r=>r.workflowDependencyRevisionV1.revision=1,
  r=>r.workflowDependencyRevisionV1.slot='a',
  r=>{r.workflowSharedV1.archives={[parent.id]:{archivedAt:20,archivedBy:'Alice',reason:'manual'}};},
  r=>{r.workflowSharedV1.duplicates={[parent.id]:{targetId:'relation-b',mergedAt:20,mergedBy:'Alice'}};},
  r=>seedDependencyCertificate(r,{...graph,[parent.id]:{'relation-a':true}},certificate),
  r=>seedDependencyCertificate(r,{...graph,'relation-b':{[parent.id]:true}},certificate)
 ]){
  const invalid=structuredClone(initial);change(invalid.rooms['room-a']);await reset(invalid);
  await deny(alice,patch,'missing certificate, another family, or incident dependency');
  const rejected=await command();assert.equal(rejected.ok,false,JSON.stringify(rejected));assert.deepEqual(await snapshot(),invalid);
 }
 await reset(initial);
 const link=planWorkflowDependencyUpdate({roomId:scope.roomId,graph,revision:0,id:'relation-b',ids:[parent.id]}).patch;
 const unrelated=planWorkflowDependencyUpdate({roomId:scope.roomId,graph,revision:0,id:'relation-b',ids:['a']}).patch;
 await deny(alice,{...patch,...link},'combined link and deletion');
 await deny(alice,{...patch,...unrelated},'combined unrelated graph revision and deletion');
 // The old incoming reference cannot disappear in the same delete request.
 const linked=structuredClone(initial),linkedGraph={...graph,'relation-b':{[parent.id]:true}};
 seedDependencyCertificate(linked.rooms['room-a'],linkedGraph,certificate);await reset(linked);
 const unlink=planWorkflowDependencyUpdate({roomId:scope.roomId,graph:linkedGraph,revision:0,id:'relation-b',ids:[]}).patch;
 await deny(alice,{...patch,...unlink},'combined unlink and deletion');
 await reset(initial);
 const committed=await command();assert.equal(committed.ok,true,JSON.stringify(committed));assert.equal(committed.createdTaskId,child.id);
 assert.deepEqual(await snapshot(),expectedFromPatch(initial,patch));
 await deny(alice,link,'deleted endpoint cannot be linked');
 await reset(initial);
 const results=await Promise.allSettled([write(patch),update(ref(who('alice')),link)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const after=await snapshot();assert.deepEqual(after,expectedFromPatch(initial,results[0].status==='fulfilled'?patch:link));
}));
test('dependency scoped recurrence deletion authority retains ordinary bulk whole suffix and single occurrence writers',async()=>withRules(async({alice,reset,snapshot,deny})=>{
 const {buildWorkflowDependencyOrder:certificate}=await import('../board-workflow-scope-v1.mjs');
 const graph={'relation-a':{'relation-b':true}};
 const initial=structuredClone(seed),room=addUnrelatedRelations(initial);
 seedDependencyCertificate(room,structuredClone(graph),certificate);
 await reset(initial);
 const common={scope,roomId:scope.roomId,db:alice,available:()=>true,now,firebaseModules:{ref,get,update}};
 const ordinary=await commitFormalTaskDelete({...common,confirmationBase:captureDeleteBaseFromRoot('a',room)});
 assert.equal(ordinary.ok,true,JSON.stringify(ordinary));
 const expected=expectedAfter(),er=expected.rooms['room-a'];
 for(const key of ['workflowSharedV1','workflowRelationRevisionV1','workflowRelationGuardV1','workflowDependencyOrderV1','workflowDependencyRevisionV1','taskRefsV1Meta'])er[key]=structuredClone(room[key]);
 er.tasks['relation-a']=room.tasks['relation-a'];er.tasks['relation-b']=room.tasks['relation-b'];
 assert.deepEqual(await snapshot(),expected);
 const blocked=await commitFormalTaskBulkDelete({...common,confirmationBases:['b','relation-b'].map(id=>captureDeleteBaseFromRoot(id,er))});
 assert.equal(blocked.error,'workflow-protected');assert.deepEqual(await snapshot(),expected);
 for(const kind of ['all','following','one']){
  const f=kind==='all'?wholeSeriesFixture(false,true):partialAuthorityFixture(),r=addUnrelatedRelations(f.initial);
  seedDependencyCertificate(r,structuredClone(graph),certificate);
  const selected=kind==='one'?f.ids[0]:f.ids[1];
  const {selection,patch}=kind==='all'?{selection:f.selection,patch:wholeSeriesPatch(f)}:await partialAuthorityPatch(f,selected,kind);
  const linked=structuredClone(f.initial);
  seedDependencyCertificate(linked.rooms['room-a'],{...graph,'relation-b':{[selected]:true}},certificate);
  await reset(linked);await deny(alice,patch,'incoming reference protects selected member');
  await reset(f.initial);
  const result=await commitFormalTaskSeriesDelete({...common,selection,deleteScope:kind});
  assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,patch));
 }
}));
test('dependency scoped recurrence mode edit authority preserves established history and denies linked and mixed updates',async()=>withRules(async({alice,who,reset,deny,snapshot,write})=>{
 const {buildWorkflowDependencyOrder:certificate,planWorkflowDependencyUpdate}=await import('../board-workflow-scope-v1.mjs');
 const {commitFormalRecurringRootEdit,planFormalRecurringRootEdit,planFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 const graph={'relation-a':{'relation-b':true}};
 for(const kind of ['legacy-implicit','established-child','native-unused']){
  const f=kind==='legacy-implicit'?successorFixture(true):kind==='established-child'?wholeSeriesFixture(false,true):null;
  const initial=f?.initial??expectedNativeCreation(nativeProofSeed(),nativeProofRecord());
  const room=addUnrelatedRelations(initial),id=kind==='legacy-implicit'?f.parent.id:kind==='established-child'?f.ids.at(-1):nativeProofId,old=room.tasks[id];
  seedDependencyCertificate(room,structuredClone(graph),certificate);
  let nextTask;
  if(kind==='native-unused'){
   const p=await nativeProofEditPatch(initial,'daily');nextTask={...p[nativeProofTaskPath],recurrenceRule:{...p[nativeProofTaskPath].recurrenceRule,selectedDates:[]}};
  }else nextTask={...old,revision:old.revision+1,updatedAt:now,updatedBy:'Alice',recurrence:'daily',recurrenceRule:{...old.recurrenceRule,interval:2,selectedDates:[]}};
  const planned=planFormalRecurringRootEdit({scope,roomId:scope.roomId,root:projectRoom(room),id,expectedRevision:old.revision,now,
    recurrence:nextTask.recurrence,recurrenceRule:nextTask.recurrenceRule,nextTask});
  assert.equal(planned.ok,true,JSON.stringify(planned));const patch=planned.patch;
  await reset(initial);
  for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,patch);
  for(const change of [
   r=>delete r.workflowDependencyOrderV1,
   r=>delete r.workflowSharedV1.dependencyRevision,
   r=>seedDependencyCertificate(r,{...graph,[id]:{'relation-a':true}},certificate),
   r=>seedDependencyCertificate(r,{...graph,'relation-b':{[id]:true}},certificate)
  ]){
   const invalid=structuredClone(initial);change(invalid.rooms['room-a']);await reset(invalid);await deny(alice,patch);
  }
  await reset(initial);
  const link=planWorkflowDependencyUpdate({roomId:scope.roomId,graph,revision:0,id:'relation-b',ids:[id]}).patch;
  const unrelated=planWorkflowDependencyUpdate({roomId:scope.roomId,graph,revision:0,id:'relation-b',ids:['a']}).patch;
  await deny(alice,{...patch,...link},'link with mode edit');await deny(alice,{...patch,...unrelated},'unrelated graph revision with mode edit');
  const commit=await commitFormalRecurringRootEdit({scope,roomId:scope.roomId,db:alice,available:()=>true,tasks:room.tasks,schedules:room.schedules,id,expectedRevision:old.revision,nextTask,now,firebaseModules:{ref,get,update}});
  assert.equal(commit.committed,true);
  const saved=await snapshot(),expected=structuredClone(patch);delete expected[rootPath+'tasks/'+id].recurrenceRule.selectedDates;
  assert.deepEqual(saved,expectedFromPatch(initial,expected));
  if(kind==='native-unused'){
   const disabled=await nativeProofEditPatch(saved,'none'),next={...disabled[nativeProofTaskPath],recurrenceRule:{...disabled[nativeProofTaskPath].recurrenceRule,selectedDates:[]}};
   const off=await commitFormalRecurringRootEdit({scope,roomId:scope.roomId,db:alice,available:()=>true,tasks:saved.rooms['room-a'].tasks,schedules:room.schedules,id,expectedRevision:saved.rooms['room-a'].tasks[id].revision,nextTask:next,now,firebaseModules:{ref,get,update}});
   assert.equal(off.committed,true);assert.deepEqual(await snapshot(),expectedNativeEdit(saved,disabled));
  }else{
   const intent=successorIntent(saved.rooms['room-a'].tasks[id],'2027-01-04'),completion=planFormalRecurringCompletion(intent);
   assert.equal(completion.ok,true,JSON.stringify(completion));await assertSucceeds(write(completion.patch));
   assert.deepEqual(await snapshot(),expectedFromPatch(saved,completion.patch));
  }
 }
}));

// Isolated archive authority: reuse the current leaf CAS. No duplicate merge,
// broad room write or personal workflow permission is introduced.
test('archive scoped authority actual CAS create restore and server eligibility',async()=>withRules(async({alice,who,reset,deny,snapshot,write,env})=>{
 const {onValue,runTransaction}=await import('firebase/database');
 const {createScopedWorkflowReader}=await import('../board-workflow-scope-v1.mjs');
 const initial=structuredClone(seed),room=initial.rooms['room-a'];
 const done={...newTask,id:'archive-task',status:'完了',completedAt:Date.now()-91*86400000,revision:2};
 const recent={...done,id:'recent-task',completedAt:Date.now()},duplicate={...done,id:'duplicate-task',duplicateOf:'archive-task'};
 Object.assign(room.tasks,{'archive-task':done,'recent-task':recent,'duplicate-task':duplicate,'open-task':{...newTask,id:'open-task'}});
 room.workflowRelationGuardV1=true;
 const archived={archivedAt:20,archivedBy:'Alice',reason:'manual'},duplicateArchive={...archived,reason:'duplicate'};
 room.workflowSharedV1={archives:{'duplicate-task':duplicateArchive},duplicates:{'duplicate-task':{targetId:done.id,mergedAt:20,mergedBy:'Alice'}}};
 const path=id=>rootPath+'workflowSharedV1/archives/'+id;
 const row={...archived,archivedAt:Date.now()};
 await reset(initial);
 for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false}),env.unauthenticatedContext().database()])await deny(actor,{[path(done.id)]:row});
 for(const [id,value] of [[done.id,{...row,archivedBy:'Forged'}],[done.id,{...row,extra:true}],[done.id,{...row,archivedAt:0}],[done.id,{...row,reason:'duplicate'}],['missing',row],['open-task',row],[recent.id,{...row,reason:'auto'}],[duplicate.id,null],[duplicate.id,row]])await deny(alice,{[path(id)]:value});
 const noGuard=structuredClone(initial);delete noGuard.rooms['room-a'].workflowRelationGuardV1;await reset(noGuard);await deny(alice,{[path(done.id)]:row});await reset(initial);
 let enabled=false,transactions=0;
 const reader=createScopedWorkflowReader({scope,readScope:()=>scope,db:alice,sdk:{ref,onValue,runTransaction:(...args)=>{transactions++;return runTransaction(...args);}},onChange:()=>{},canWriteArchives:()=>enabled,readTaskRecord:id=>room.tasks[id]??null});
 const wait=async f=>{for(let i=0;i<200;i++){if(f())return;await new Promise(r=>setTimeout(r,25));}throw Error('archive listener timeout');};
 reader.start();
 try{
  await wait(()=>reader.read().state==='ready');
  assert.equal((await reader.archiveTask(done.id,'manual',null)).ok,false);assert.equal(transactions,0);enabled=true;
  assert.deepEqual(await reader.archiveTask(done.id,'manual',null),{ok:true});
  await wait(()=>reader.read().shared.archives?.[done.id]?.reason==='manual');
  const stored=reader.read().shared.archives[done.id];assert.equal(stored.archivedBy,'Alice');
  const expected=expectedFromPatch(initial,{[path(done.id)]:stored});assert.deepEqual(await snapshot(),expected);
  await deny(alice,{[path(done.id)]:{...row,archivedAt:stored.archivedAt+1}},'archive cannot be overwritten');
  const reopen={...done,status:'Open',completedAt:0,revision:done.revision+1,updatedBy:'Alice',updatedAt:now};
  await deny(alice,{[rootPath+'tasks/'+done.id]:reopen},'archived task cannot be reopened');
  assert.equal((await reader.unarchiveTask(done.id,{...stored,archivedAt:stored.archivedAt+1})).conflict,true);
  assert.deepEqual(await reader.unarchiveTask(done.id,stored),{ok:true});await wait(()=>!reader.read().shared.archives?.[done.id]);
  assert.deepEqual(await snapshot(),initial);
  assert.deepEqual(await reader.archiveTask(done.id,'auto',null),{ok:true});await wait(()=>reader.read().shared.archives?.[done.id]?.reason==='auto');
  const auto=reader.read().shared.archives[done.id];assert.deepEqual(await reader.unarchiveTask(done.id,auto),{ok:true});
  await wait(()=>!reader.read().shared.archives?.[done.id]);assert.deepEqual(await snapshot(),initial);
  assert.equal(transactions,4);
  await assertSucceeds(write({[rootPath+'tasks/'+done.id]:reopen}));assert.deepEqual(await snapshot(),expectedFromPatch(initial,{[rootPath+'tasks/'+done.id]:reopen}));
  await deny(alice,{[path(done.id)]:row},'stale completed snapshot cannot archive reopened task');
 }finally{reader.dispose();}
}));
test('archive scoped authority preserves unrelated archived records during series deletion and denies mixed removal',async()=>withRules(async({alice,reset,deny,snapshot})=>{
 const f=wholeSeriesFixture(false,true),room=addUnrelatedRelations(f.initial);
 const {buildWorkflowDependencyOrder}=await import('../board-workflow-scope-v1.mjs');
 seedDependencyCertificate(room,{'relation-a':{'relation-b':true}},buildWorkflowDependencyOrder);
 room.tasks['relation-a']={...room.tasks['relation-a'],status:'完了',completedAt:20};
 const archive={archivedAt:30,archivedBy:'Alice',reason:'manual'};
 room.workflowSharedV1.archives={'relation-a':archive};
 const patch=wholeSeriesPatch(f),root=f.ids[0],path=rootPath+'workflowSharedV1/archives/'+root;
 const protectedRoot=structuredClone(f.initial);protectedRoot.rooms['room-a'].workflowSharedV1.archives[root]=archive;
 await reset(protectedRoot);await deny(alice,patch);await deny(alice,{...patch,[path]:null},'restore and delete cannot be combined');
 const args={scope,roomId:scope.roomId,db:alice,available:()=>true,selection:f.selection,now,firebaseModules:{ref,get,update}};
 assert.equal((await commitFormalTaskSeriesDelete(args)).ok,false);
 await reset(f.initial);await deny(alice,{...patch,[path]:archive},'archive and delete cannot be combined');
 const result=await commitFormalTaskSeriesDelete(args);assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,patch));
}));
test('archive scoped authority preserves independent archive during recurring mode edit and refuses an uncertified duplicate row',async()=>withRules(async({alice,reset,deny,snapshot})=>{
 const {commitFormalRecurringRootEdit,planFormalRecurringRootEdit}=await import('../board-recurring-task-v1.mjs');
 const f=wholeSeriesFixture(false,true),room=addUnrelatedRelations(f.initial),id=f.ids.at(-1),old=room.tasks[id];
 room.tasks['relation-a']={...room.tasks['relation-a'],status:'完了',completedAt:20};
 const archive={archivedAt:30,archivedBy:'Alice',reason:'manual'};room.workflowSharedV1.archives={'relation-a':archive};
 const nextTask={...old,revision:old.revision+1,updatedAt:now,updatedBy:'Alice',recurrence:'daily',recurrenceRule:{...old.recurrenceRule,interval:2,selectedDates:[]}};
 const args={scope,roomId:scope.roomId,db:alice,available:()=>true,tasks:room.tasks,schedules:room.schedules,id,expectedRevision:old.revision,nextTask,now,firebaseModules:{ref,get,update}};
 const planned=planFormalRecurringRootEdit({...args,root:projectRoom(room),recurrence:nextTask.recurrence,recurrenceRule:nextTask.recurrenceRule});
 assert.equal(planned.ok,true,JSON.stringify(planned));const patch=planned.patch;
 const alternate=structuredClone(f.initial);alternate.rooms['room-a'].workflowSharedV1.archives[id]=archive;
 await reset(alternate);await deny(alice,patch);await assert.rejects(commitFormalRecurringRootEdit(args),/workflow-protected/);
 // The formal planner refuses a row without its task link, archive and index.
 const dup=structuredClone(f.initial);dup.rooms['room-a'].workflowSharedV1.duplicates={'relation-a':{targetId:'relation-b',mergedAt:20,mergedBy:'Alice'}};
 await reset(dup);await assert.rejects(commitFormalRecurringRootEdit(args),/workflow-protected/);
 await reset(f.initial);const result=await commitFormalRecurringRootEdit(args);assert.equal(result.committed,true,JSON.stringify(result));
 const expected=structuredClone(patch);delete expected[rootPath+'tasks/'+id].recurrenceRule.selectedDates;assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,expected));
}));

// One merge per case. The source owns a relation to an outside task, a relation
// to the surviving task and an overlapping relation, so every move is visible.
function duplicateMergeFixture({sourceExtra={},relations=true,dependencies=false}={}){
 const f=wholeSeriesFixture(false,true),room=addUnrelatedRelations(f.initial);
 room.tasks['dup-s']={...newTask,id:'dup-s',title:'Source',description:'Source text',tags:['s','both'],revision:4,
  comments:[{id:'cs',author:'Bob',text:'From source',createdAt:11}],checklist:[{id:'ks',text:'Source step',done:true}],history:[{id:'hs',author:'Bob',text:'Old source',createdAt:12}],...sourceExtra};
 room.tasks['dup-t']={...newTask,id:'dup-t',title:'Target',description:'Target text',tags:['both'],revision:7,
  comments:[{id:'ct',author:'Alice',text:'From target',createdAt:10}],checklist:[{id:'kt',text:'Target step',done:false}],history:[{id:'ht',author:'Alice',text:'Old target',createdAt:9}]};
 if(relations){
  const pairs=[['dup-s','relation-a'],['dup-s','dup-t'],['dup-s','relation-b'],['dup-t','relation-b']];
  for(const [a,b] of pairs){(room.workflowSharedV1.relations[a]??={})[b]=true;(room.workflowSharedV1.relations[b]??={})[a]=true;}
 }
 return {...f,room,dependencies};
}
async function duplicateMergeTools(){
 globalThis.window??={};await import('../workspace-duplicate-atomic-v544.js');
 const workflow=await import('../board-workflow-scope-v1.mjs');
 const build=globalThis.window.WorkBoardDuplicateAtomicV544.buildMergedRecords;
 const plan=(room,extra={})=>workflow.planWorkflowDuplicateMerge({scope,roomId:scope.roomId,source:'dup-s',target:'dup-t',
  sourceTask:room.tasks['dup-s'],targetTask:room.tasks['dup-t'],expectedSourceRevision:room.tasks['dup-s'].revision,expectedTargetRevision:room.tasks['dup-t'].revision,
  shared:room.workflowSharedV1??{},relationVersion:room.workflowSharedV1?.relationRevision??0,taskExists:id=>Object.hasOwn(room.tasks,id),buildMergedRecords:build,now,...extra});
 return {...workflow,build,plan};
}
const duplicateRow={targetId:'dup-t',mergedAt:20,mergedBy:'Alice'},duplicateArchiveRow={archivedAt:20,archivedBy:'Alice',reason:'duplicate'};
// A room that already completed one unrelated merge.
function withCommittedDuplicate(room,source='relation-a',target='relation-b'){
 room.tasks[source]={...room.tasks[source],status:'完了',completedAt:20,duplicateOf:target};
 (room.taskRefsV1[target]??={}).duplicates={[source]:true};
 room.workflowSharedV1.duplicates={[source]:{...duplicateRow,targetId:target}};
 room.workflowSharedV1.archives={...room.workflowSharedV1.archives,[source]:duplicateArchiveRow};
}

test('duplicate scoped authority commits one complete merge and moves every relation with exact room preservation',async()=>withRules(async({alice,who,env,reset,deny,snapshot})=>{
 const {plan,buildWorkflowDependencyOrder,validWorkflowDuplicates}=await duplicateMergeTools(),shared=rootPath+'workflowSharedV1/';
 for(const kind of ['relations','plain','dependency']){
  const f=duplicateMergeFixture({relations:kind!=='plain'}),room=f.room;
  if(kind==='dependency')seedDependencyCertificate(room,{'dup-t':{'relation-a':true}},buildWorkflowDependencyOrder);
  const planned=plan(room);assert.equal(planned.ok,true,JSON.stringify(planned));const patch=planned.patch;
  await reset(f.initial);
  // Every single leaf is mandatory; none can be omitted or saved alone.
  for(const path of Object.keys(patch)){
   const omitted={...patch};delete omitted[path];await deny(alice,omitted,kind+' omitted '+path);
   if(!path.startsWith(rootPath+'tasks/dup-'))await deny(alice,{[path]:patch[path]},kind+' alone '+path);
  }
  await deny(alice,{[rootPath+'tasks/dup-s']:patch[rootPath+'tasks/dup-s']},'task link alone');
  for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false}),env.unauthenticatedContext().database()])await deny(actor,patch,kind+' unauthorized');
  const change=(path,value)=>({...patch,[path]:value}),source=patch[rootPath+'tasks/dup-s'],target=patch[rootPath+'tasks/dup-t'];
  for(const [label,forged] of [
   ['row target',change(shared+'duplicates/dup-s',{...patch[shared+'duplicates/dup-s'],targetId:'relation-b'})],
   ['row actor',change(shared+'duplicates/dup-s',{...patch[shared+'duplicates/dup-s'],mergedBy:'Bob'})],
   ['row extra',change(shared+'duplicates/dup-s',{...patch[shared+'duplicates/dup-s'],extra:true})],
   ['task link',change(rootPath+'tasks/dup-s',{...source,duplicateOf:'relation-b'})],
   ['archive reason',change(shared+'archives/dup-s',{...patch[shared+'archives/dup-s'],reason:'manual'})],
   ['stale source',change(rootPath+'tasks/dup-s',{...source,revision:source.revision-1})],
   ['stale target',change(rootPath+'tasks/dup-t',{...target,revision:target.revision+1})],
   ['target archived',{...patch,[shared+'archives/dup-t']:{...patch[shared+'archives/dup-s'],reason:'manual'}}],
   ['source deletion',change(rootPath+'tasks/dup-s',null)],
   ['extra index row',{...patch,[rootPath+'taskRefsV1/dup-t/duplicates/a']:true}]
  ])await deny(alice,forged,kind+' forged '+label);
  if(kind!=='plain'){
   // Dropping an outside relation, or inventing one at the target, is refused.
   const lost={...patch};for(const p of [shared+'relations/dup-t/relation-a',shared+'relations/relation-a/dup-t'])delete lost[p];
   await deny(alice,lost,'relation lost');
   await deny(alice,{...patch,[shared+'relations/dup-t/a']:true,[shared+'relations/a/dup-t']:true},'relation invented');
  }
  const outside={...patch};delete outside[rootPath+'taskRefsV1/dup-t/duplicates/dup-s'];outside[rootPath+'taskRefsV1/a/duplicates/dup-s']=true;await deny(alice,outside,'index at another target');
  await assertSucceeds(update(ref(alice),patch));
  const after=await snapshot(),saved=after.rooms['room-a'];
  // RTDB does not store empty arrays; the fixture writes none in the patch.
  assert.deepEqual(after,expectedFromPatch(f.initial,patch));
  assert.equal(validWorkflowDuplicates(saved.workflowSharedV1,saved.tasks),true);
  assert.equal(saved.tasks['dup-s'].duplicateOf,'dup-t');assert.equal(saved.tasks['dup-s'].description,'Source text');
  assert.deepEqual(saved.tasks['dup-t'].comments.map(x=>x.id),['ct','cs']);assert.deepEqual(saved.tasks['dup-t'].tags,['both','s']);
  if(kind!=='plain')assert.deepEqual(saved.workflowSharedV1.relations,{'relation-a':{'relation-b':true,'dup-t':true},'relation-b':{'relation-a':true,'dup-t':true},'dup-t':{'relation-a':true,'relation-b':true}});
  await deny(alice,patch,'same merge cannot repeat');
  // No client can undo, redirect or detach the committed record.
  for(const undo of [{[shared+'duplicates/dup-s']:null},{[shared+'duplicates/dup-s/targetId']:'a'},{[shared+'archives/dup-s']:null},{[rootPath+'taskRefsV1/dup-t/duplicates/dup-s']:null},
   {[rootPath+'tasks/dup-s']:{...saved.tasks['dup-s'],revision:saved.tasks['dup-s'].revision+1,duplicateOf:''}}])await deny(alice,undo,'committed merge is immutable');
 }
}));

test('duplicate scoped authority refuses chains archived endpoints dependencies and a pending recurring source',async()=>withRules(async({alice,reset,deny})=>{
 const {plan,build,buildWorkflowDependencyOrder}=await duplicateMergeTools();
 for(const [error,mutate] of [
  ['duplicate-chain',r=>withCommittedDuplicate(r,'relation-a','dup-s')],
  ['duplicate-chain',r=>withCommittedDuplicate(r,'dup-t','relation-b')],
  ['duplicate-archived',r=>{r.tasks['dup-s'].status='完了';r.workflowSharedV1.archives={'dup-s':{...duplicateArchiveRow,reason:'manual'}};}],
  ['duplicate-archived',r=>{r.tasks['dup-t'].status='完了';r.workflowSharedV1.archives={'dup-t':{...duplicateArchiveRow,reason:'manual'}};}],
  ['duplicate-source-dependency',r=>seedDependencyCertificate(r,{'dup-s':{'relation-a':true}},buildWorkflowDependencyOrder)],
  ['duplicate-source-dependency',r=>seedDependencyCertificate(r,{'relation-a':{'dup-s':true}},buildWorkflowDependencyOrder)],
  ['duplicate-pending-recurrence',r=>{r.tasks['dup-s'].recurrence='weekly';r.tasks['dup-s'].recurrenceRule={...r.tasks['dup-s'].recurrenceRule,seriesId:'dup-s'};(r.taskRefsV1['dup-s']??={}).tasks={'dup-s':{recurrenceSeriesId:true}};}],
  [null,r=>delete r.workflowRelationGuardV1],[null,r=>delete r.taskRefsV1Meta]
 ]){
  const f=duplicateMergeFixture({relations:false}),room=f.room,base=plan(room);assert.equal(base.ok,true,JSON.stringify(base));
  mutate(room);if(error)assert.equal(plan(room).error,error);
  // Rebuild only the records so that the server condition itself is exercised.
  const {sourceNext,targetNext}=build(room.tasks['dup-s'],room.tasks['dup-t'],'dup-s','dup-t',now,'Alice');
  await reset(f.initial);await deny(alice,{...base.patch,[rootPath+'tasks/dup-s']:sourceNext,[rootPath+'tasks/dup-t']:targetNext},String(error));
 }
}));

test('duplicate scoped authority allows unrelated recurring deletion and cadence edits and fences both endpoints',async()=>withRules(async({alice,reset,deny,snapshot})=>{
 const {commitFormalRecurringRootEdit,planFormalRecurringRootEdit}=await import('../board-recurring-task-v1.mjs');
 const common={scope,roomId:scope.roomId,db:alice,available:()=>true,now,firebaseModules:{ref,get,update}};
 // Whole series next to a completed unrelated merge.
 {
  const f=wholeSeriesFixture(false,true),room=addUnrelatedRelations(f.initial);withCommittedDuplicate(room);
  const patch=wholeSeriesPatch(f);await reset(f.initial);
  const result=await commitFormalTaskSeriesDelete({...common,selection:f.selection});assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,patch));
  for(const [source,target] of [[f.ids[1],'relation-b'],['relation-a',f.ids[1]]]){
   const g=structuredClone(f.initial),r=g.rooms['room-a'];delete r.tasks['relation-a'].duplicateOf;delete r.taskRefsV1['relation-b'];delete r.workflowSharedV1.archives;
   withCommittedDuplicate(r,source,target);await reset(g);await deny(alice,patch,'series endpoint '+source+' -> '+target);
   assert.equal((await commitFormalTaskSeriesDelete({...common,selection:f.selection})).ok,false);assert.deepEqual(await snapshot(),expectedFromPatch(g,{}));
  }
 }
 // Suffix and single occurrence.
 for(const deleteScope of ['following','one']){
  const f=partialAuthorityFixture(),room=addUnrelatedRelations(f.initial);withCommittedDuplicate(room);
  const selected=deleteScope==='following'?f.ids[1]:f.ids[0];
  const {selection,patch}=await partialAuthorityPatch(f,selected,deleteScope);await reset(f.initial);
  const result=await commitFormalTaskSeriesDelete({...common,selection,deleteScope});assert.equal(result.ok,true,deleteScope+JSON.stringify(result));
  assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,patch));
  const g=structuredClone(f.initial),r=g.rooms['room-a'];r.taskRefsV1[selected]={...r.taskRefsV1[selected],duplicates:{b:true}};
  await reset(g);await deny(alice,patch,deleteScope+' reverse index alone fences the target');
 }
 // Cadence edit of the latest occurrence.
 const f=wholeSeriesFixture(false,true),room=addUnrelatedRelations(f.initial),id=f.ids.at(-1),old=room.tasks[id];withCommittedDuplicate(room);
 const nextTask={...old,revision:old.revision+1,updatedAt:now,updatedBy:'Alice',recurrence:'daily',recurrenceRule:{...old.recurrenceRule,interval:2,selectedDates:[]}};
 const args={...common,tasks:room.tasks,schedules:room.schedules,id,expectedRevision:old.revision,nextTask};
 const planned=planFormalRecurringRootEdit({...args,root:projectRoom(room),recurrence:nextTask.recurrence,recurrenceRule:nextTask.recurrenceRule});assert.equal(planned.ok,true,JSON.stringify(planned));
 for(const [source,target] of [[id,'relation-b'],['relation-a',id]]){
  const g=structuredClone(f.initial),r=g.rooms['room-a'];delete r.tasks['relation-a'].duplicateOf;delete r.taskRefsV1['relation-b'];delete r.workflowSharedV1.archives;
  withCommittedDuplicate(r,source,target);await reset(g);await deny(alice,planned.patch,'cadence endpoint '+source+' -> '+target);
  await assert.rejects(commitFormalRecurringRootEdit(args));
 }
 await reset(f.initial);assert.equal((await commitFormalRecurringRootEdit(args)).committed,true);
 const expected=structuredClone(planned.patch);delete expected[rootPath+'tasks/'+id].recurrenceRule.selectedDates;assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,expected));
}));

test('duplicate scoped authority actual writer is gated single-shot and safe under concurrent changes',async()=>withRules(async({env,alice,who,reset,snapshot,write})=>{
 const {onValue}=await import('firebase/database'),{build,validWorkflowDuplicates}=await duplicateMergeTools(),{createScopedWorkflowReader}=await import('../board-workflow-scope-v1.mjs');
 const wait=async f=>{for(let i=0;i<200;i++){if(f())return;await new Promise(r=>setTimeout(r,25));}throw Error('duplicate listener timeout');};
 const run=async(initial,fn)=>{
  await reset(initial);let enabled=true,writes=0,before=null;
  const sdk={ref,onValue,get,update:async(...args)=>{writes++;if(before)await before();return update(...args);}};
  const reader=createScopedWorkflowReader({scope,readScope:()=>scope,db:alice,sdk,onChange:()=>{},canWriteDuplicates:()=>enabled,buildMergedRecords:build,readTaskIds:()=>new Set(Object.keys(initial.rooms['room-a'].tasks))});
  reader.start();
  try{await wait(()=>reader.read().state==='ready');await fn({reader,writes:()=>writes,enable:v=>{enabled=v;},before:v=>{before=v;}});}finally{reader.dispose();}
 };
 const f=duplicateMergeFixture(),path=rootPath+'tasks/';
 await run(f.initial,async({reader,writes,enable})=>{
  enable(false);assert.equal((await reader.mergeDuplicate('dup-s','dup-t',4,7)).error,'write-not-available');enable(true);
  assert.equal((await reader.mergeDuplicate('dup-s','dup-t',3,7)).conflict,true);assert.equal(writes(),0);
  assert.deepEqual(await reader.mergeDuplicate('dup-s','dup-t',4,7),{ok:true});assert.equal(writes(),1);
  const room=(await snapshot()).rooms['room-a'];assert.equal(validWorkflowDuplicates(room.workflowSharedV1,room.tasks),true);assert.equal(room.workflowRelationRevisionV1.taskId,'dup-s');
 });
 // A competing edit between the read and the write wins; nothing is resent.
 await run(f.initial,async({reader,writes,before})=>{
  const edited={...f.room.tasks['dup-t'],title:'Edited meanwhile',revision:8,updatedBy:'Alice',updatedAt:now};
  before(()=>write({[path+'dup-t']:edited}));
  const result=await reader.mergeDuplicate('dup-s','dup-t',4,7);assert.equal(result.ok,false);assert.equal(result.conflict,true);assert.equal(writes(),1);
  assert.deepEqual(await snapshot(),expectedFromPatch(f.initial,{[path+'dup-t']:edited}));
 });
 // Simultaneous A->B and B->A merges can never both commit.
 const plain=duplicateMergeFixture({relations:false});
 const {planWorkflowDuplicateMerge}=await duplicateMergeTools(),r=plain.room;
 const one=(source,target)=>planWorkflowDuplicateMerge({scope,roomId:scope.roomId,source,target,sourceTask:r.tasks[source],targetTask:r.tasks[target],expectedSourceRevision:r.tasks[source].revision,expectedTargetRevision:r.tasks[target].revision,shared:r.workflowSharedV1,relationVersion:1,taskExists:()=>true,buildMergedRecords:build,now}).patch;
 for(const [left,right] of [[one('dup-s','dup-t'),one('dup-t','dup-s')],[one('dup-s','dup-t'),one('dup-t','b')],[one('dup-s','dup-t'),one('b','dup-s')]]){
  await reset(plain.initial);
  const results=await Promise.allSettled([update(ref(alice),left),update(ref(who('alice')),right)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  const winner=results[0].status==='fulfilled'?left:right;assert.deepEqual(await snapshot(),expectedFromPatch(plain.initial,winner));
 }
}));
