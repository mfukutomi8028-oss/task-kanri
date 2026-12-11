// Isolated candidate Rules test. Never load production configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {get,ref,set,update,onValue,runTransaction} from 'firebase/database';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)
  throw Error('Run only with the dedicated demo database emulator');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const own='boardPrivateV1/room-a/alice/statusSettings',other='boardPrivateV1/room-a/bob/statusSettings';
const membership='boardAccessV1/room-a/alice/approved';
const account=(displayName,role,approved=true)=>({displayName,role,approved});
const done='\u5b8c\u4e86',first={statuses:['A',done],revision:1,updatedAt:10},next={statuses:['A','B',done],revision:2,updatedAt:11};

test('candidate status write is owner-scoped, schema-checked and revision-bound',{timeout:120000},async()=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const at=(ctx,path)=>ref(ctx.database(),path);
    await admin(db=>set(ref(db),{
      boardAccessV1:{'room-a':{alice:account('Alice','viewer'),bob:account('Bob','editor'),chief:account('Chief','admin'),retired:account('Retired','editor',false)}},
      rooms:{'room-a':{meta:{sharedV1:{users:['Alice','Bob','Chief']},statusesByUser:{Bob:['Legacy']}}}},
      boardPrivateV1:{'room-a':{alice:{stickyNotes:{s:{text:'Keep'}}},bob:{statusSettings:{...first,statuses:['Bob',done]}}}}
    }));
    const alice=who('alice'),bob=who('bob'),chief=who('chief'),target=at(alice,own);
    for(const ctx of [bob,chief,who('retired'),who('outsider'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()]){
      await assertFails(set(at(ctx,own),first));await assertFails(get(at(ctx,own)));
    }
    await assertFails(set(target,{...first,revision:2}));
    await assertSucceeds(set(target,first));
    let stop;
    try{
      await new Promise((resolve,reject)=>{stop=onValue(target,resolve,reject);});
      const result=await assertSucceeds(runTransaction(target,current=>current?.revision===1?next:undefined,{applyLocally:false}));
      assert.equal(result.committed,true);assert.deepEqual(result.snapshot.val(),next);
    }finally{stop?.();}
    const updated={...next,revision:3,updatedAt:12};
    for(const invalid of [{...next,statuses:['Stale',done]}, {...updated,revision:4},{...updated,revision:2.5},{...updated,updatedAt:-1},{...updated,unexpected:true},{...updated,statuses:[]},{...updated,statuses:['',done]},{...updated,statuses:['x'.repeat(21),done]},{...updated,statuses:{0:'A',bad:'B'}},{...updated,statuses:{0:'A',256:done}},{...updated,statuses:[{secret:'invalid'},done]},null]){
      await assertFails(set(target,invalid));
    }
    await assertFails(set(at(alice,own+'/statuses/0'),'No revision'));
    await assertFails(set(at(alice,own+'/revision'),null));
    await assertFails(set(at(alice,other),updated));
    await assertFails(set(at(alice,'boardPrivateV1/room-a/alice'),{statusSettings:updated}));
    await assertFails(update(ref(alice.database()),{[own]:updated,'rooms/room-a/meta/sharedV1/roomName':'No shared write'}));
    await admin(async db=>{
      assert.deepEqual((await get(ref(db,own))).val(),next);
      assert.deepEqual((await get(ref(db,other))).val(),{...first,statuses:['Bob',done]});
      assert.deepEqual((await get(ref(db,'boardPrivateV1/room-a/alice/stickyNotes'))).val(),{s:{text:'Keep'}});
    });
    await admin(db=>set(ref(db,membership),false));
    const revoked=who('alice');await assertFails(get(at(revoked,own)));await assertFails(set(at(revoked,own),updated));
  }finally{await env.cleanup();}
});
