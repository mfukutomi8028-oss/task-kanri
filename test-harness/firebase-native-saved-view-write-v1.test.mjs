// Candidate Rules only. Never connect this harness to a live database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,setPriority,runTransaction} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const root='boardPrivateV1/room-a',own=root+'/alice/workflowV1',other=root+'/bob/workflowV1';
const view={taskLayout:'list',taskGrouping:'deadline',columnSort:{key:'due',direction:'asc',secondaryKey:'priority',secondaryDirection:'desc'},updatedAt:10};
const next={...view,taskLayout:'board',taskGrouping:'status',updatedAt:11};
const member=(displayName,role,approved=true)=>({displayName,role,approved});
test('saved view candidate authorization and complete record shape',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
  const at=(ctx,path)=>ref(ctx.database(),path),alice=who('alice'),path=own+'/savedView';
  const seed=()=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','viewer'),bob:member('Alice','editor'),chief:member('Chief','admin'),retired:member('Retired','editor',false)}},boardPrivateV1:{'room-a':{alice:{workflowV1:{reminders:{taskA:{at:1000,note:'Keep',updatedAt:10}}}},bob:{workflowV1:{savedView:view}}}}}));
  await t.test('approved owner creates and updates own view; other private fields remain unchanged',async()=>{
   await seed();await assertSucceeds(set(at(alice,path),view));await assertSucceeds(get(at(alice,path)));
   const tx=await assertSucceeds(runTransaction(at(alice,path),current=>current?.updatedAt===10?next:current===null?null:undefined,{applyLocally:false}));assert.equal(tx.committed,true);assert.deepEqual(tx.snapshot.val(),next);
   assert.deepEqual((await get(at(alice,own+'/reminders/taskA'))).val(),{at:1000,note:'Keep',updatedAt:10});
   await admin(async db=>assert.deepEqual((await get(ref(db,other+'/savedView'))).val(),view));
  });
  await t.test('same display name, admin of another UID, unapproved and invalid authentication cannot write',async()=>{
   await seed();for(const ctx of [who('bob'),who('chief'),who('retired'),who('outsider'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()])await assertFails(set(at(ctx,path),view));
   await assertFails(set(at(alice,other+'/savedView'),next));await assertFails(set(at(alice,'boardPrivateV1/room-b/alice/workflowV1/savedView'),view));
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(set(at(who('alice'),path),view));
  });
  await t.test('invalid shape, deletion, priorities and parent grants are denied',async()=>{
   await seed();await assertSucceeds(set(at(alice,path),view));
   for(const value of [null,{...view,extra:true},{...view,taskLayout:'unknown'},{...view,taskGrouping:'unknown'},{...view,updatedAt:1.5},{...view,updatedAt:-1},{...view,columnSort:{...view.columnSort,secondaryKey:'due'}},{...view,columnSort:{...view.columnSort,secondaryDirection:'invalid'}},{...view,columnSort:{...view.columnSort,extra:true}},{...view,columnSort:{key:'due',direction:'asc'}}])await assertFails(set(at(alice,path),value));
   await assertFails(set(at(alice,path+'/taskLayout'),null));await assertFails(setPriority(at(alice,path),1));await assertFails(setPriority(at(alice,path+'/columnSort/key'),1));
   await assertFails(set(at(alice,own),{savedView:next}));await assertFails(update(at(alice,root),{'alice/workflowV1/savedView':next,'bob/workflowV1/savedView':next}));
   assert.deepEqual((await get(at(alice,path))).val(),view);
  });
 }finally{await env.cleanup();}
});
