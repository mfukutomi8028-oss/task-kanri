// Isolated demo emulator only. No production configuration or records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const shared='rooms/room-a/workflowSharedV1',own='boardPrivateV1/room-a/alice/workflowV1',other='boardPrivateV1/room-a/bob/workflowV1';
const member=(displayName,role,approved=true)=>({displayName,role,approved});
const publicData={dependencies:{t1:{t2:true}},archives:{t1:{archivedAt:1}}};
const personal={reminders:{t1:{at:12,note:'Private'}},inbox:{i1:{taskId:'t1',title:'Private'}},savedView:{taskLayout:'list',updatedAt:2}};
test('two formal workflow subtrees are read-only and owner-isolated',{timeout:120000},async()=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const at=(ctx,path)=>ref(ctx.database(),path);
    await admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),bob:member('Bob','viewer'),chief:member('Chief','admin'),revoked:member('Revoked','editor',false)}},rooms:{'room-a':{workflowSharedV1:publicData,workflowV148:{reminders:{Bob:{t1:{note:'Legacy'}}}},workflowV152:{inbox:{Bob:{i1:{title:'Legacy'}}}}}},boardPrivateV1:{'room-a':{alice:{workflowV1:personal,reminders:{legacy:{note:'Old path'}},inbox:{legacy:{title:'Old path'}}},bob:{workflowV1:{savedView:{taskLayout:'board'}}}}}}));
    const alice=who('alice'),bob=who('bob'),chief=who('chief');
    for(const ctx of [alice,bob,chief])assert.deepEqual((await assertSucceeds(get(at(ctx,shared)))).val(),publicData);
    assert.deepEqual((await assertSucceeds(get(at(alice,own)))).val(),personal);await assertSucceeds(get(at(bob,other)));
    for(const ctx of [bob,chief])await assertFails(get(at(ctx,own)));
    await assertFails(get(at(alice,other)));
    for(const ctx of [who('outsider'),who('revoked'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()]){await assertFails(get(at(ctx,shared)));await assertFails(get(at(ctx,own)));}
    for(const path of ['rooms/room-a','rooms/room-a/workflowV148','rooms/room-a/workflowV152','boardPrivateV1/room-a/alice','boardPrivateV1/room-a/alice/reminders','boardPrivateV1/room-a/alice/inbox'])await assertFails(get(at(alice,path)));
    await assertFails(update(at(alice,own),{savedView:{taskLayout:'board'}}));await assertFails(update(at(chief,shared),{dependencies:{}}));
    await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(get(at(who('alice'),shared)));await assertFails(get(at(who('alice'),own)));
  }finally{await env.cleanup();}
});
