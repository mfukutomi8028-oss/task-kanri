// Synthetic isolated Rules proof only. Never use a live Firebase project.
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
const room='rooms/room-a/',taskPath=room+'tasks/task-new',schedulePath=room+'schedules/schedule-a',startPath=room+'taskStarts/task-new';
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const task={id:'task-new',title:'Prepare',description:'',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'2026-12-20',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:200,updatedAt:200,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const schedule={id:'schedule-a',title:'Meeting',startAt:'2026-12-20T00:00:00.000Z',endAt:'2026-12-20T01:00:00.000Z',assignee:'Bob',category:'IT',location:'Office',memo:'Preserve me',relatedTaskId:'',recurrenceSeriesId:'series-a',recurrenceDate:'2026-12-20',createdAt:10,createdBy:'Bob',updatedAt:30,updatedBy:'Bob',revision:4,lastChange:{label:'Edit',summary:'Previous edit',details:['original detail']}};
const linked={...schedule,relatedTaskId:'task-new',updatedBy:'Alice',updatedAt:200,revision:5};
const start={date:'2026-12-16',revision:1,updatedBy:'Alice',updatedAt:200};
const edgePath=room+'taskRefsV1/task-new/schedules/schedule-a';
const patch={[taskPath]:task,[schedulePath]:linked,[startPath]:start,[edgePath]:true};
const member=(displayName,role,approved=true)=>({displayName,role,approved});
test('schedule to task atomic direct SDK Rules contract',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),viewer=who('viewer'),other=who('other'),anonymous=who('alice',{email_verified:true,firebase:{sign_in_provider:'anonymous'}}),unverified=who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}});
  const reset=(source=schedule,existingTask=null,existingStart=null)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{schedules:{'schedule-a':source},...(existingTask?{tasks:{'task-new':existingTask}}:{}),...(existingStart?{taskStarts:{'task-new':existingStart}}:{})},'room-b':{schedules:{'schedule-a':schedule}}}}));
  const expect=async (source=schedule,created=null,date=null)=>admin(async db=>{assert.deepEqual((await get(ref(db,schedulePath))).val(),source);assert.deepEqual((await get(ref(db,taskPath))).val(),created);assert.deepEqual((await get(ref(db,startPath))).val(),date);assert.deepEqual((await get(ref(db,'rooms/room-b/schedules/schedule-a'))).val(),schedule);});
  const write=(db,changes=patch)=>update(ref(db),changes);
  const save=date=>writer({scope,roomId:scope.roomId,currentTask:null,currentStart:null,nextTask:task,create:true,date,expectedStartRevision:0,now:200,db:alice,available:()=>true,firebaseModules:{ref,update},scheduleLink:{currentSchedule:schedule,expectedRevision:4}});
  await t.test('canonical writer saves two or three leaves without changing the source content',async()=>{
   await reset();assert.equal((await assertSucceeds(save(start.date))).committed,true);await expect(linked,task,start);
   await reset();assert.equal((await assertSucceeds(save(''))).committed,true);await expect(linked,task,null);
  });
  await t.test('link only, stale revision, other source changes and invalid target reject every leaf',async()=>{
   await reset();for(const bad of [{[schedulePath]:linked},{...patch,[schedulePath]:{...linked,revision:4}},{...patch,[schedulePath]:{...linked,relatedTaskId:'missing'}},{...patch,[schedulePath]:{...linked,memo:'Changed'}},{...patch,[schedulePath]:{...linked,lastChange:{...linked.lastChange,details:['changed']}}},{...patch,[startPath]:{...start,date:'2026-12-21'}}]){await assertFails(write(alice,bad));await expect();}
  });
  await t.test('existing task, orphan start and already linked source cannot be overwritten',async()=>{
   const existing={...task,title:'Existing'};await reset(schedule,existing);await assertFails(write(alice,{...patch,[taskPath]:{...task,revision:2}}));await expect(schedule,existing);
   await reset(schedule,null,start);await assertFails(write(alice,{[taskPath]:task,[schedulePath]:linked}));await expect(schedule,null,start);
   const prior={...schedule,relatedTaskId:'another'};await reset(prior);await assertFails(write(alice));await expect(prior);
  });
  await t.test('viewers, wrong room, invalid provider, unverified and revoked users cannot link',async()=>{
   await reset();for(const db of [viewer,other,anonymous,unverified,env.unauthenticatedContext().database()])await assertFails(write(db));await expect();
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice));await expect();
  });
 }finally{await env.cleanup();}
});
