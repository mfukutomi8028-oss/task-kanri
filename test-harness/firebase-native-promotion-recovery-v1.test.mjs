// Isolated demo RTDB emulator only. The receipt is seeded by the test admin
// to isolate recovery authorization from the separate promotion-create tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,setPriority} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const own='boardPrivateV1/room-a/alice',path=own+'/todoPromotions/todo-a/4';
const receipt={taskId:'task-new',sourceRevision:4,completedRevision:5,committedAt:30};
const member=(displayName,role,approved=true)=>({displayName,role,approved});
test('receipt-only acknowledgement requires an existing exact record and current editor scope',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const alice=who('alice'),at=(ctx,p=path)=>ref(ctx.database(),p);
    const seed=()=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),bob:member('Bob','editor'),chief:member('Chief','admin')}},boardPrivateV1:{'room-a':{alice:{todoPromotions:{'todo-a':{4:receipt}},todos:{'todo-a':{id:'todo-a',owner:'Alice',ownerUid:'alice',text:'Keep',memo:'Private',order:1,revision:5,completed:true,completedAt:30,createdAt:1,updatedAt:30}}}}},rooms:{'room-a':{tasks:{'task-new':{id:'task-new',title:'Keep',createdBy:'Alice',updatedBy:'Alice',revision:1}}}}}));
    await t.test('identical update is acknowledged and never recreates task or changes ToDo',async()=>{
      await seed();await assertSucceeds(update(at(alice),receipt));await assertSucceeds(update(at(alice),receipt));
      await admin(async db=>{assert.deepEqual((await get(ref(db,path))).val(),receipt);assert.equal((await get(ref(db,own+'/todos/todo-a/revision'))).val(),5);assert.equal((await get(ref(db,'rooms/room-a/tasks/task-new/revision'))).val(),1);});
    });
    await t.test('missing receipt and changed values or metadata cannot be acknowledged',async()=>{
      await seed();await assertFails(update(at(alice,own+'/todoPromotions/todo-a/3'),receipt));
      for(const invalid of [{taskId:'other-task'},{sourceRevision:3},{completedRevision:6},{committedAt:31},{unknown:true},{taskId:null}])await assertFails(update(at(alice),invalid));
      await assertFails(set(at(alice),null));await assertFails(setPriority(at(alice),1));await assertFails(setPriority(at(alice,path+'/taskId'),1));
      assert.deepEqual((await get(at(alice))).val(),receipt);
    });
    await t.test('other accounts, unverified, anonymous, role change and revocation cannot confirm',async()=>{
      await seed();for(const ctx of [who('bob'),who('chief'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()])await assertFails(update(at(ctx),receipt));
      await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/role'),'viewer'));await assertFails(update(at(who('alice')),receipt));
      await admin(async db=>{await set(ref(db,'boardAccessV1/room-a/alice/role'),'editor');await set(ref(db,'boardAccessV1/room-a/alice/approved'),false);});await assertFails(update(at(who('alice')),receipt));
    });
  }finally{await env.cleanup();}
});
