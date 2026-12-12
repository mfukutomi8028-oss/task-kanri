// Synthetic isolated Rules proof only. Never use live credentials or data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {planScopedTodoPromotion} from '../todo-sync-v136.js';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const source={id:'todo-a',owner:'Alice',text:'Private title',memo:'Private memo',completed:false,completedAt:0,order:3,revision:4,createdAt:10,updatedAt:20};
const context={todoId:'todo-a',owner:'Alice',baseRevision:4,taskId:'task-new'};
const task={id:'task-new',title:'Shared title',description:'Shared description',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'2026-12-20',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:0,createdAt:30,updatedAt:30,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const room='rooms/room-a/',own='boardPrivateV1/room-a/alice/';
const taskPath=room+'tasks/task-new',todoPath=own+'todos/todo-a',receiptPath=own+'todoPromotions/todo-a/4',startPath=room+'taskStarts/task-new';
const date='2026-12-16',start={date,revision:1,updatedBy:'Alice',updatedAt:30};
const plan=d=>planScopedTodoPromotion({scope,roomId:'room-a',source,context,task,existingTask:null,now:30,startIntent:{date:d,revision:0},currentStart:null});
const patch=plan(date).patch,blank=plan('').patch;
const member=(displayName,role)=>({displayName,role,approved:true});
test('native promotion receipt binds optional start to the same atomic commit',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),viewer=who('viewer'),other=who('other');
  const reset=(orphan=null)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Viewer','viewer'),other:member('Other','editor')}},boardPrivateV1:{'room-a':{alice:{todos:{'todo-a':source}}}},...(orphan?{rooms:{'room-a':{taskStarts:{'task-new':orphan}}}}:{})}));
  const write=(db,changes)=>update(ref(db),changes);
  const unchanged=(orphan=null)=>admin(async db=>{assert.deepEqual((await get(ref(db,todoPath))).val(),source);assert.equal((await get(ref(db,taskPath))).val(),null);assert.equal((await get(ref(db,receiptPath))).val(),null);assert.deepEqual((await get(ref(db,startPath))).val(),orphan);});
  await t.test('planner writes all four leaves or three with explicit blank and receipt-only replay is exact',async()=>{
   for(const changes of [patch,blank]){
    await reset();await assertSucceeds(write(alice,changes));
    await admin(async db=>{for(const p of [taskPath,todoPath,receiptPath,startPath])assert.deepEqual((await get(ref(db,p))).val(),changes[p]??null);});
    await assertSucceeds(update(ref(alice,receiptPath),changes[receiptPath]));
    await assertFails(update(ref(alice,receiptPath),{startDate:changes===patch?'2026-12-17':date}));
    await assertFails(set(ref(alice,receiptPath+'/startDate'),null));
   }
  });
  await t.test('missing or mismatched start, blank with extra start, stale and orphan source abort the whole promotion',async()=>{
   await reset();const missing={...patch};delete missing[startPath];
   for(const bad of [missing,{...patch,[startPath]:{...start,date:'2026-12-17'}},{...patch,[startPath]:{...start,updatedAt:31}},{...patch,[receiptPath]:{...patch[receiptPath],startDate:''}},{...blank,[startPath]:start},{...patch,[todoPath]:{...patch[todoPath],revision:6}}]){
    await assertFails(write(alice,bad));await unchanged();
   }
   for(const changes of [patch,blank]){await reset(start);await assertFails(write(alice,changes));await unchanged(start);}
  });
  await t.test('receipt-only recovery stays historical after a legitimate later date edit',async()=>{
   await reset();await assertSucceeds(write(alice,patch));
   const later={...start,date:'2026-12-18',revision:2,updatedAt:40};
   await assertSucceeds(write(alice,{[taskPath]:{...patch[taskPath],revision:2,updatedAt:40},[startPath]:later}));
   await assertSucceeds(update(ref(alice,receiptPath),patch[receiptPath]));
   await admin(async db=>{assert.deepEqual((await get(ref(db,startPath))).val(),later);assert.equal((await get(ref(db,taskPath+'/revision'))).val(),2);assert.deepEqual((await get(ref(db,receiptPath))).val(),patch[receiptPath]);});
  });
  await t.test('other owner, viewer, unverified and revoked users cannot create or replay a receipt',async()=>{
   await reset();for(const db of [viewer,other,who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}})])await assertFails(write(db,patch));await unchanged();
   await assertSucceeds(write(alice,patch));for(const db of [viewer,other])await assertFails(update(ref(db,receiptPath),patch[receiptPath]));
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(update(ref(who('alice'),receiptPath),patch[receiptPath]));
  });
 }finally{await env.cleanup();}
});
