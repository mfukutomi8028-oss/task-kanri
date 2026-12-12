// Isolated demo only. No production configuration or deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const window={};runInNewContext(readFileSync(new URL('../workspace-start-date-v548.js',import.meta.url),'utf8'),{window});
const writer=window.WorkBoardStartDatePersistenceV548.commitFormalTaskStart;
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const room='rooms/room-a/',taskPath=room+'tasks/task-a',startPath=room+'taskStarts/task-a';
const member=(displayName,role)=>({displayName,role,approved:true});
const base={id:'task-a',title:'Before',dueDate:'2026-12-20',createdBy:'Bob',updatedBy:'Bob',createdAt:10,updatedAt:20,revision:3};
const start={date:'2026-12-15',revision:2,updatedBy:'Bob',updatedAt:20};
const next={...base,title:'After',updatedBy:'Alice',revision:4,updatedAt:30};
const nextStart={date:'2026-12-16',revision:3,updatedBy:'Alice',updatedAt:30};
const create={id:'task-new',title:'New task',description:'',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'2026-12-20',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:30,updatedAt:30,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const patch={[taskPath]:next,[startPath]:nextStart};
test('ordinary task and explicit start date atomic Rules contract',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),chief=who('chief'),viewer=who('viewer'),other=who('other'),anonymous=who('alice',{email_verified:true,firebase:{sign_in_provider:'anonymous'}}),unverified=who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}});
  const seed={boardAccessV1:{'room-a':{alice:member('Alice','editor'),chief:member('Chief','admin'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{tasks:{'task-a':base},taskStarts:{'task-a':start}},'room-b':{tasks:{'task-a':base},taskStarts:{'task-a':start}}},boardPrivateV1:{'room-a':{alice:{sentinel:'private'},other:{sentinel:'other'}}}};
  const reset=()=>admin(db=>set(ref(db),seed));
  const expect=async (task=base,date=start)=>admin(async db=>{assert.deepEqual((await get(ref(db,taskPath))).val(),task);assert.deepEqual((await get(ref(db,startPath))).val(),date);assert.equal((await get(ref(db,'boardPrivateV1/room-a/other/sentinel'))).val(),'other');});
  const write=(db,changes=patch)=>update(ref(db),changes);
  await t.test('canonical writer updates both leaves with exact revisions and creates a new task with start',async()=>{
   await reset();const save=extra=>writer({scope,roomId:scope.roomId,currentTask:base,currentStart:start,nextTask:next,create:false,date:nextStart.date,expectedStartRevision:2,now:30,db:alice,available:()=>true,firebaseModules:{ref,update},...extra});
   assert.equal((await assertSucceeds(save())).committed,true);await expect(next,nextStart);
   assert.equal((await assertSucceeds(save({currentTask:null,currentStart:null,nextTask:create,create:true,expectedStartRevision:0}))).committed,true);
   await admin(async db=>{assert.deepEqual((await get(ref(db,room+'tasks/task-new'))).val(),create);assert.deepEqual((await get(ref(db,room+'taskStarts/task-new'))).val(),{...nextStart,revision:1});});
  });
  await t.test('stale task or start, missing paired task change and deletion are rejected atomically',async()=>{
   await reset();for(const bad of [{...patch,[taskPath]:{...next,revision:3}},{...patch,[startPath]:{...nextStart,revision:2}},{...patch,[startPath]:{...nextStart,revision:4}},{[startPath]:nextStart},{...patch,[startPath]:null},{...patch,[taskPath]:{...next,knowledgeId:'unproved-link'}}])await assertFails(write(alice,bad));await expect();
   await assertFails(write(alice,{[room+'taskStarts/orphan']:{...nextStart,revision:1}}));await expect();
  });
  await t.test('date ordering is enforced in both directions, including a task-only deadline edit',async()=>{
   await reset();for(const bad of [{...patch,[startPath]:{...nextStart,date:'2026-12-21'}},{...patch,[taskPath]:{...next,dueDate:'2026-12-14'}},{[taskPath]:{...next,dueDate:'2026-12-14'}},{...patch,[startPath]:{...nextStart,date:'2026-13-01'}},{...patch,[startPath]:{...nextStart,extra:true}}])await assertFails(write(alice,bad));await expect();
   const cleared={...nextStart,date:''},earlier={...next,dueDate:'2026-12-14'};await assertSucceeds(write(alice,{[taskPath]:earlier,[startPath]:cleared}));await expect(earlier,cleared);
  });
  await t.test('editor cannot spoof another user or write another room or parent',async()=>{
   await reset();for(const db of [viewer,other,anonymous,unverified,env.unauthenticatedContext().database()])await assertFails(write(db));
   await assertFails(write(alice,{...patch,[startPath]:{...nextStart,updatedBy:'Bob'}}));await assertFails(write(alice,{'rooms/room-b/tasks/task-a':next,'rooms/room-b/taskStarts/task-a':nextStart}));await assertFails(set(ref(alice,room+'taskStarts'),{'task-a':nextStart}));await expect();
   await assertSucceeds(write(chief,{[taskPath]:{...next,updatedBy:'Chief'},[startPath]:{...nextStart,updatedBy:'Chief'}}));await expect({...next,updatedBy:'Chief'},{...nextStart,updatedBy:'Chief'});
  });
  await t.test('revocation and collision with a legacy revision-zero task deny the paired write',async()=>{
   await reset();await assertSucceeds(get(ref(alice,taskPath)));await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice));await expect();
   await reset();await admin(db=>set(ref(db,room+'tasks/task-new'),{...create,revision:0}));await assertFails(write(alice,{[room+'tasks/task-new']:create,[room+'taskStarts/task-new']:{...nextStart,revision:1}}));
   await admin(async db=>{assert.equal((await get(ref(db,room+'tasks/task-new/revision'))).val(),0);assert.equal((await get(ref(db,room+'taskStarts/task-new'))).exists(),false);});
  });
 }finally{await env.cleanup();}
});
