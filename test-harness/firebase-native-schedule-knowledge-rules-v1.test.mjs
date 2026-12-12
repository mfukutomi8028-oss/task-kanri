// Dedicated demo-only proof for ordinary schedule writes and knowledge edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,runTransaction,onValue} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const room='rooms/room-a',sPath=room+'/schedules/s-1',kPath=room+'/knowledge/k-1';
const schedule={id:'s-1',title:'Meeting',startAt:'2026-12-12T01:00:00.000Z',endAt:'2026-12-12T02:00:00.000Z',assignee:'Alice',category:'General',location:'',memo:'',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',createdAt:100,createdBy:'Bob',updatedAt:101,updatedBy:'Alice',revision:3,lastChange:{label:'',summary:''}};
const knowledge={id:'k-1',taskId:'t-1',title:'Guide',summary:'',symptom:'',action:'Procedure',checkpoint:'',author:'Bob',createdAt:100,revision:4};
const member=(displayName,role)=>({displayName,role,approved:true});
const sNext={...schedule,title:'Edited',revision:4,updatedAt:102};
const kNext={...knowledge,action:'Edited procedure',revision:5};
test('ordinary schedule and knowledge Rules preserve scope, identity and revision',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),chief=who('chief'),viewer=who('viewer'),outsider=who('other'),anonymous=who('alice',{email_verified:true,firebase:{sign_in_provider:'anonymous'}}),unverified=who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}});
  const seed={boardAccessV1:{'room-a':{alice:member('Alice','editor'),chief:member('Chief','admin'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{schedules:{'s-1':schedule},knowledge:{'k-1':knowledge}},'room-b':{schedules:{'s-1':schedule},knowledge:{'k-1':knowledge}}}};
  const reset=()=>admin(db=>set(ref(db),seed));
  const unchanged=()=>admin(async db=>{assert.deepEqual((await get(ref(db,sPath))).val(),schedule);assert.deepEqual((await get(ref(db,kPath))).val(),knowledge);});
  const read=(db,path)=>get(ref(db,path));
  const write=(db,path,value)=>set(ref(db,path),value);
  async function commit(db,path,revision,next){
   const target=ref(db,path);let stop;
   try{
    await new Promise((resolve,reject)=>{stop=onValue(target,()=>resolve(),reject);});
    return await runTransaction(target,current=>current?.revision===revision?next:undefined,{applyLocally:false});
   }finally{if(stop)stop();}
  }
  await t.test('authorized editor can create independent schedule and edit one existing record per transaction',async()=>{
   await reset();const create={...schedule,id:'s-2',createdBy:'Alice',revision:1};await assertSucceeds(write(alice,room+'/schedules/s-2',create));
   const s=await assertSucceeds(commit(alice,sPath,3,sNext));assert.equal(s.committed,true);
   const k=await assertSucceeds(commit(alice,kPath,4,kNext));assert.equal(k.committed,true);
   await admin(async db=>{assert.deepEqual((await read(db,sPath)).val(),sNext);assert.deepEqual((await read(db,kPath)).val(),kNext);assert.deepEqual((await read(db,room+'/schedules/s-2')).val(),create);});
  });
  await t.test('administrator can edit existing records, viewer and wrong account cannot',async()=>{
   await reset();await assertSucceeds(write(chief,sPath,{...sNext,updatedBy:'Chief'}));await assertSucceeds(write(chief,kPath,kNext));
   await reset();for(const db of [viewer,outsider,anonymous,unverified,env.unauthenticatedContext().database()]){await assertFails(write(db,sPath,sNext));await assertFails(write(db,kPath,kNext));}await unchanged();
  });
  await t.test('bad revisions, author and link changes, deletion and new knowledge are rejected',async()=>{
   await reset();for(const patch of [{revision:3},{revision:5},{id:'bad'},{createdBy:'Alice'},{updatedBy:'Bob'},{createdAt:200},{relatedTaskId:'t-1'},{recurrenceSeriesId:'series'},{recurrenceDate:'2026-12-12'},{endAt:schedule.startAt},{endAt:'2026-12-12T00:00:00.000Z'},{startAt:'not-a-date'},{title:''},{memo:'x'.repeat(1001)},{extra:true}])await assertFails(write(alice,sPath,{...sNext,...patch}));
   for(const patch of [{revision:4},{revision:6},{id:'bad'},{author:'Alice'},{taskId:'t-2'},{createdAt:200},{title:''},{action:''},{extra:true}])await assertFails(write(alice,kPath,{...kNext,...patch}));
   await assertFails(write(alice,sPath,null));await assertFails(write(alice,kPath,null));await assertFails(write(alice,room+'/knowledge/k-2',{...knowledge,id:'k-2',revision:1}));await assertFails(write(alice,room+'/schedules/s-2',{...schedule,id:'s-2',revision:1,createdBy:'Alice',relatedTaskId:'t-1'}));await unchanged();
  });
  await t.test('collection and room replacement, other-room writes and mixed forbidden patch are rejected',async()=>{
   await reset();await assertFails(write(alice,room+'/schedules',{'s-1':sNext}));await assertFails(write(alice,room+'/knowledge',{'k-1':kNext}));await assertFails(write(alice,room,{schedules:{'s-1':sNext},knowledge:{'k-1':kNext}}));await assertFails(write(alice,'rooms/room-b/schedules/s-1',sNext));await assertFails(update(ref(alice),{[sPath]:sNext,[kPath]:{...kNext,author:'Alice'}}));await unchanged();
  });
  await t.test('an already-read draft is denied after membership suspension',async()=>{
   await reset();await read(alice,sPath);await read(alice,kPath);await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice,sPath,sNext));await assertFails(write(alice,kPath,kNext));await unchanged();
  });
 }finally{await env.cleanup();}
});
