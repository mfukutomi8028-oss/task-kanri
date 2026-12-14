// Dedicated demo RTDB only. No live credentials or production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {commitFormalScheduleDelete} from '../board-schedule-delete-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const schedule={id:'s-1',title:'Meeting',startAt:'2026-12-12T01:00:00.000Z',endAt:'2026-12-12T02:00:00.000Z',assignee:'Alice',category:'General',location:'Office',memo:'Keep',relatedTaskId:'t-1',recurrenceSeriesId:'',recurrenceDate:'',createdAt:10,createdBy:'Bob',updatedAt:20,updatedBy:'Bob',revision:4,lastChange:{label:'Edit',summary:'Previous edit'}};
const task={id:'t-1',title:'Task',revision:5,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,knowledgeId:''};
const schedulePath='rooms/room-a/schedules/s-1',fencePath='rooms/room-a/scheduleDeletionV1/s-1',taskPath='rooms/room-a/tasks/t-1';
const fence={scheduleRevision:4,deletedBy:'Alice',deletedAt:30};
const edgePath='rooms/room-a/taskRefsV1/t-1/schedules/s-1';
const patch={[schedulePath]:null,[fencePath]:fence,[edgePath]:null};
const member=(displayName,role)=>({displayName,role,approved:true});
test('atomic single schedule deletion uses authoritative revision and no series mutation',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),viewer=who('viewer'),other=who('other');
  const reset=(source=schedule,marker=null)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{tasks:{'t-1':task},...(source?{schedules:{'s-1':source}}:{}),...(source?.relatedTaskId==='t-1'?{taskRefsV1:{'t-1':{schedules:{'s-1':true}}}}:{}),...(marker?{scheduleDeletionV1:{'s-1':marker}}:{})},'room-b':{schedules:{'s-1':schedule}}}}));
  const expect=async (source=schedule,marker=null)=>admin(async db=>{for(const [p,v] of [[schedulePath,source],[fencePath,marker],[taskPath,task],['rooms/room-b/schedules/s-1',schedule]])assert.deepEqual((await get(ref(db,p))).val(),v);});
  const write=(db,changes=patch)=>update(ref(db),changes);
  await t.test('canonical writer deletes schedule but keeps related task and other room unchanged',async()=>{
   await reset();assert.equal((await assertSucceeds(commitFormalScheduleDelete({scope,roomId:'room-a',id:'s-1',expectedRevision:4,currentSchedule:schedule,now:30,db:alice,available:()=>true,firebaseModules:{ref,update}}))).committed,true);await expect(null,fence);
  });
  await t.test('stale revision and recurrence members cannot be deleted',async()=>{
   for(const source of [{...schedule,revision:5,title:'Newer'},{...schedule,recurrenceSeriesId:'series-a'},{...schedule,recurrenceDate:'2026-12-12'}]){await reset(source);await assertFails(write(alice));await expect(source);}
  });
  await t.test('missing leaves, wrong revision, invalid actor, fields or time fail atomically',async()=>{
   await reset();for(const bad of [{[schedulePath]:null},{[fencePath]:fence},{...patch,[fencePath]:{...fence,scheduleRevision:3}},{...patch,[fencePath]:{...fence,deletedBy:'Bob'}},{...patch,[fencePath]:{...fence,deletedAt:0}},{...patch,[fencePath]:{...fence,extra:true}},{...patch,[taskPath]:null}]){await assertFails(write(alice,bad));await expect();}
  });
  await t.test('legacy absence of recurrence fields is accepted for a non-series record',async()=>{
   const source={...schedule,relatedTaskId:''};delete source.recurrenceSeriesId;delete source.recurrenceDate;await reset(source);await assertSucceeds(write(alice,{[schedulePath]:null,[fencePath]:fence}));await expect(null,fence);
  });
  await t.test('fence cannot be read or changed by client, and the deleted ID cannot be recreated',async()=>{
   await reset();await assertSucceeds(write(alice));await assertFails(get(ref(alice,fencePath)));await assertFails(get(ref(alice,'rooms/room-a/scheduleDeletionV1')));
   for(const v of [null,fence,{...fence,deletedAt:31}])await assertFails(set(ref(alice,fencePath),v));
   await assertFails(set(ref(alice,schedulePath),{...schedule,revision:1,createdBy:'Alice',updatedBy:'Alice',relatedTaskId:''}));await expect(null,fence);
  });
  await t.test('viewer, other room, unverified or revoked account cannot delete or plant a fence',async()=>{
   await reset();for(const db of [viewer,other,who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),env.unauthenticatedContext().database()])await assertFails(write(db));await expect();
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice));await expect();
  });
 }finally{await env.cleanup();}
});
