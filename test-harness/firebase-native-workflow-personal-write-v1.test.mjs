// Candidate Rules only. Never connect this test to a live database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,runTransaction} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const own='boardPrivateV1/room-a/alice/workflowV1',other='boardPrivateV1/room-a/bob/workflowV1';
const reminder={at:1000,note:'Keep',updatedAt:10},event={taskId:'task-a',type:'update',title:'Title',body:'Body',actor:'Bob',createdAt:5,readAt:0};
const member=(displayName,role,approved=true)=>({displayName,role,approved});
test('personal workflow candidate writes are confined to the approved owner',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const alice=who('alice'),at=(ctx,path)=>ref(ctx.database(),path);
    const seed=()=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','viewer'),bob:member('Bob','editor'),chief:member('Chief','admin'),retired:member('Retired','editor',false)}},boardPrivateV1:{'room-a':{alice:{workflowV1:{reminders:{'task-a':reminder},inbox:{'event-a':event}}},bob:{workflowV1:{reminders:{'task-b':reminder},inbox:{'event-b':event}}}}},rooms:{'room-a':{workflowSharedV1:{archives:{'task-a':{archivedAt:10}}}}}}));
    const reminderPath=own+'/reminders/task-a',readPath=own+'/inbox/event-a/readAt';
    await t.test('viewer can create edit and clear own reminders and toggle existing readAt',async()=>{
      await seed();await assertSucceeds(set(at(alice,own+'/reminders/new'),reminder));
      await assertSucceeds(set(at(alice,reminderPath),{...reminder,at:2000}));await assertSucceeds(set(at(alice,reminderPath),null));
      await assertSucceeds(set(at(alice,readPath),50));await assertSucceeds(set(at(alice,readPath),0));
      assert.deepEqual((await get(at(alice,own+'/inbox/event-a'))).val(),event);
    });
    await t.test('foreign owner, anonymous, unverified and revoked accounts cannot write',async()=>{
      await seed();for(const ctx of [who('bob'),who('chief'),who('outsider'),who('retired'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()]){await assertFails(set(at(ctx,reminderPath),reminder));await assertFails(set(at(ctx,readPath),50));}
      await assertFails(set(at(alice,other+'/reminders/task-b'),reminder));await assertFails(set(at(alice,other+'/inbox/event-b/readAt'),50));
      await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(set(at(who('alice'),readPath),50));
    });
    await t.test('shape and exact leaf authorization reject malformed records and event creation or edits',async()=>{
      await seed();for(const value of [{...reminder,at:0},{...reminder,at:1.5},{...reminder,note:'x'.repeat(241)},{...reminder,extra:true},{at:1000,updatedAt:10}])await assertFails(set(at(alice,reminderPath),value));
      for(const value of [null,-1,1.5,'50'])await assertFails(set(at(alice,readPath),value));
      await assertFails(set(at(alice,own+'/inbox/missing/readAt'),50));await assertFails(set(at(alice,own+'/inbox/event-a/title'),'Changed'));await assertFails(set(at(alice,own+'/inbox/event-a'),event));await assertFails(set(at(alice,own+'/inbox/event-a'),null));
      await assertFails(set(at(alice,own+'/reminders'),{'task-a':reminder}));await assertFails(set(at(alice,own),null));
      await assertFails(update(at(alice,own),{'inbox/event-a/readAt':50,'inbox/event-a/title':'Changed'}));
      assert.deepEqual((await get(at(alice,own+'/inbox/event-a'))).val(),event);
    });
    await t.test('recipient alone creates a complete own notice for an existing task and can never replace it',async()=>{
      await seed();await admin(db=>set(ref(db,'rooms/room-a/tasks/task-a'),{id:'task-a',title:'Synthetic'}));
      const notice={taskId:'task-a',type:'assign',title:'Assigned',body:'',actor:'Bob',createdAt:20,readAt:0},path=own+'/inbox/assign_task-a_h1';
      for(const ctx of [who('bob'),who('chief'),who('retired'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()])await assertFails(set(at(ctx,path),notice));
      await assertFails(set(at(alice,other+'/inbox/assign_task-a_h1'),notice));
      const {body,...partial}=notice;
      for(const value of [partial,{...notice,extra:true},{...notice,taskId:'missing'},{...notice,taskId:'task-a/title'},{...notice,type:'update'},{...notice,title:''},{...notice,title:'x'.repeat(121)},{...notice,body:'x'.repeat(301)},{...notice,body:{nested:'x'}},{...notice,actor:''},{...notice,createdAt:0},{...notice,createdAt:1.5},{...notice,readAt:1}])await assertFails(set(at(alice,path),value));
      await assertFails(set(at(alice,own+'/inbox/'+'x'.repeat(181)),notice));await assertFails(set(at(alice,own+'/inbox'),{n:notice}));
      const tx=await assertSucceeds(runTransaction(at(alice,path),current=>current===null?notice:undefined,{applyLocally:false}));assert.equal(tx.committed,true);
      await assertSucceeds(set(at(alice,path+'/readAt'),50));
      for(const value of [notice,{...notice,title:'Changed'},null])await assertFails(set(at(alice,path),value));
      for(const key of ['title','extra'])await assertFails(set(at(alice,path+'/'+key),'x'));
      assert.deepEqual((await get(at(alice,path))).val(),{...notice,readAt:50});
    });
    await t.test('transactions preserve expected-base semantics at the permitted paths',async()=>{
      await seed();await assertSucceeds(get(at(alice,own)));
      const tx=await assertSucceeds(runTransaction(at(alice,reminderPath),current=>current?.updatedAt===10?{...reminder,at:2000,updatedAt:11}:current===null?null:undefined,{applyLocally:false}));assert.equal(tx.committed,true);assert.equal(tx.snapshot.val()?.at,2000);
      const read=await assertSucceeds(runTransaction(at(alice,readPath),current=>current===0?50:current===null?null:undefined,{applyLocally:false}));assert.equal(read.committed,true);assert.equal(read.snapshot.val(),50);
    });
  }finally{await env.cleanup();}
});
