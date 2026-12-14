// Emulator proof for the formal indexed task deletion writer and Rules.
// Runs only against the dedicated demo project; never deploys or mutates production.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {captureDeleteBaseFromRoot,captureScopedDeleteBase,prepareScopedDelete} from '../task-delete-v134.js';
import {commitFormalTaskDelete,commitFormalTaskBulkDelete} from '../board-task-delete-v1.mjs';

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
function projectRoom(room){return Object.fromEntries(collections.map(key=>[key,room[key]??null]));}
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
async function withRules(fn){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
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
  changed.rooms['room-a'].taskRefsV1.a.tasks={b:{[relation.edge]:true}};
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
 await deny(alice,{[rootPath+'taskRefsV1/a/tasks/b']:{duplicateOf:true}});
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
 for(const invalid of [
  {[edge]:null},
  {[path]:{...next,recurrence:'none',recurrenceRule:{...next.recurrenceRule,seriesId:''}},[edge]:null},
  {[path]:{...next,recurrence:'daily'}},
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
 await deny(alice,{...patch,[rootPath+'taskRefsV1/a/tasks/'+intent.child.id+'/duplicateOf']:true});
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

// Candidate authority for an unused root. History readiness is supplied only
// by the trusted synthetic fixture; clients may not create or change it.
const recurrenceHistoryPath=rootPath+'taskRecurrenceHistoryV1';
const editPath=rootPath+'tasks/b',editEdge=rootPath+'taskRefsV1/b/tasks/b/recurrenceSeriesId';
function rootEditFixture(mode='none',implicit=false){
 const initial=structuredClone(seed),room=initial.rooms['room-a'];
 const original=mode==='none'?{...newTask,id:'b',revision:2}:{...recurringRoot('b',implicit?'':'b'),recurrence:mode,revision:2};
 room.tasks.b=original;
 if(mode!=='none'){
  room.taskRefsV1.b.tasks={b:{recurrenceSeriesId:true}};
  room.taskRefsV1Meta.initialLinkedTaskReferences++;
 }
 room.taskRecurrenceHistoryV1={version:1,complete:true};
 return initial;
}
function rootEditRule(mode){
 return {...newTask.recurrenceRule,anchorDate:mode==='none'?'':'2026-12-14',seriesId:mode==='none'?'':'b',occurrenceDate:'',selectedDates:[]};
}
async function rootEditPatch(initial,mode){
 const {planFormalRecurringRootEdit}=await import('../board-recurring-task-v1.mjs');
 const room=initial.rooms['room-a'];
 const result=planFormalRecurringRootEdit({scope,roomId:scope.roomId,root:projectRoom(room),id:'b',expectedRevision:room.tasks.b.revision,recurrence:mode,recurrenceRule:rootEditRule(mode),now});
 assert.equal(result.ok,true,JSON.stringify(result));return result.patch;
}
function expectedRootEdit(initial,patch){
 const expected=structuredClone(initial),room=expected.rooms['room-a'];
 room.tasks.b=structuredClone(patch[editPath]);
 // RTDB does not retain empty arrays or empty intermediate objects.
 delete room.tasks.b.recurrenceRule.selectedDates;
 if(patch[editEdge]===true)room.taskRefsV1.b.tasks={b:{recurrenceSeriesId:true}};
 if(patch[editEdge]===null)delete room.taskRefsV1.b.tasks;
 return expected;
}
test('recurring root edit authority enables recurrence with the exact self edge',async()=>withRules(async({reset,write,snapshot})=>{
 const initial=rootEditFixture(),patch=await rootEditPatch(initial,'daily');
 await reset(initial);await assertSucceeds(write(patch));assert.deepEqual(await snapshot(),expectedRootEdit(initial,patch));
}));
test('recurring root edit authority disables and changes unused explicit and implicit roots',async()=>withRules(async({reset,write,snapshot})=>{
 for(const implicit of [false,true])for(const mode of ['none','weekly']){
  const initial=rootEditFixture('daily',implicit),patch=await rootEditPatch(initial,mode);
  await reset(initial);await assertSucceeds(write(patch));assert.deepEqual(await snapshot(),expectedRootEdit(initial,patch));
 }
}));
test('recurring root edit authority requires trusted complete history and rejects protected roots',async()=>withRules(async({reset,alice,who,deny})=>{
 const initial=rootEditFixture(),patch=await rootEditPatch(initial,'daily');
 for(const history of [undefined,{version:2,complete:true},{version:1,complete:false},{version:1,complete:true,protected:{b:true}}]){
  const invalid=structuredClone(initial);if(history===undefined)delete invalid.rooms['room-a'].taskRecurrenceHistoryV1;else invalid.rooms['room-a'].taskRecurrenceHistoryV1=history;
  await reset(invalid);await deny(alice,patch);
  await deny(alice,{[recurrenceHistoryPath]:{version:1,complete:true}});
  await deny(alice,{...patch,[recurrenceHistoryPath]:{version:1,complete:true}});
 }
 await reset(initial);for(const uid of ['viewer','revoked','other'])await deny(who(uid),patch);
 await deny(who('alice',{email_verified:false}),patch);
}));
test('recurring root edit authority rejects missing or fabricated edges and malformed mode changes',async()=>withRules(async({reset,alice,deny})=>{
 const initial=rootEditFixture(),patch=await rootEditPatch(initial,'daily'),next=patch[editPath];
 await reset(initial);
 for(const invalid of [{[editPath]:next},{[editEdge]:true},{...patch,[rootPath+'taskRefsV1/a/tasks/b/recurrenceSeriesId']:true},{...patch,[editEdge]:false},{...patch,[editPath]:{...next,revision:2}},{...patch,[editPath]:{...next,recurrence:'unknown'}},{...patch,[editPath]:{...next,recurrenceRule:{...next.recurrenceRule,seriesId:'a'}}},{...patch,[editPath]:{...next,recurrenceRule:{...next.recurrenceRule,generatedCount:1}}},{...patch,[editPath]:{...next,recurrenceRule:{...next.recurrenceRule,interval:0}}},{...patch,[editPath]:{...next,recurrenceRule:{...next.recurrenceRule,anchorDate:''}}},{...patch,[editPath]:{...next,status:'\u5b8c\u4e86'}}])await deny(alice,invalid);
 const active=rootEditFixture('daily'),off=await rootEditPatch(active,'none');await reset(active);
 await deny(alice,{[editPath]:off[editPath]});await deny(alice,{[editEdge]:null});
}));
test('recurring root edit authority rejects existing successor history and unrelated incoming links',async()=>withRules(async({reset,alice,deny})=>{
 const initial=rootEditFixture('daily'),patch=await rootEditPatch(initial,'none');
 for(const mutate of [room=>{room.tasks.b.recurrenceRule.generatedCount=1;},room=>{room.tasks.b.nextRecurringTaskId='child';},room=>{room.tasks.b.recurringParentId='a';},room=>{room.tasks.b.operationId='old';},room=>{room.tasks.b.status='\u5b8c\u4e86';},room=>{room.workflowSharedV1={existing:{value:true}};},room=>{room.taskRefsV1Meta.complete=false;},room=>{room.tasks.other={id:'other',revision:1,duplicateOf:'b'};room.taskRefsV1.b.tasks.other={duplicateOf:true};}]){
  const invalid=structuredClone(initial);mutate(invalid.rooms['room-a']);await reset(invalid);await deny(alice,patch);
 }
}));
test('recurring root edit authority refuses a stale edit after an atomic successor commit',async()=>withRules(async({reset,alice,deny,snapshot})=>{
 const initial=rootEditFixture('weekly'),patch=await rootEditPatch(initial,'none'),parent=initial.rooms['room-a'].tasks.b;
 const {commitFormalRecurringCompletion}=await import('../board-recurring-task-v1.mjs');
 await reset(initial);
 const intent=successorIntent(parent,'2026-12-21');
 const result=await commitFormalRecurringCompletion({...intent,db:alice,available:()=>true,firebaseModules:{ref,update}});
 assert.equal(result.committed,true);
 const expected=structuredClone(initial);applyExpectedSuccessor(expected,intent);assert.deepEqual(await snapshot(),expected);
 await deny(alice,patch);
 const fresh={...patch,[editPath]:{...patch[editPath],revision:4}};
 await deny(alice,fresh);
}));
