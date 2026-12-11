// Synthetic scoped metadata read contract; do not load production configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {get,ref,set} from 'firebase/database';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)
  throw Error('Run only with the dedicated demo database emulator');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const shared='rooms/room-a/meta/sharedV1',own='boardPrivateV1/room-a/alice/statusSettings',other='boardPrivateV1/room-a/bob/statusSettings';
const account=(displayName,role,approved=true)=>({displayName,role,approved});
const record={statuses:['Alice only','\u5b8c\u4e86'],revision:2,updatedAt:12};
const metadata={users:['Alice','Bob','Chief'],categories:['IT'],roomName:'Synthetic',_revisions:{roomName:2}};

test('formal metadata has one approved shared read and one own-only read; shared writes remain denied',{timeout:120000},async()=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const verified=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const at=(ctx,path)=>ref(ctx.database(),path);
    await admin(db=>set(ref(db),{
      boardAccessV1:{'room-a':{alice:account('Alice','editor'),bob:account('Bob','viewer'),chief:account('Chief','admin'),retired:account('Retired','editor',false)},'room-b':{bob:account('Bob','editor')}},
      rooms:{'room-a':{meta:{sharedV1:metadata,statusesByUser:{Bob:['Legacy private']}}},'room-b':{meta:{sharedV1:{users:['Bob']}}}},
      boardPrivateV1:{'room-a':{alice:{statusSettings:record},bob:{statusSettings:{...record,statuses:['Bob only','\u5b8c\u4e86']}}}}
    }));
    const alice=verified('alice'),bob=verified('bob'),chief=verified('chief');
    const denied=[verified('retired'),verified('outsider'),verified('alice',{email_verified:false}),verified('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()];
    for(const member of [alice,bob,chief]){
      assert.deepEqual((await assertSucceeds(get(at(member,shared)))).val(),metadata);
      await assertFails(get(at(member,'rooms/room-a/meta')));
      await assertFails(get(at(member,'rooms/room-a/meta/statusesByUser')));
      await assertFails(set(at(member,shared+'/roomName'),'Unauthorized edit'));
    }
    for(const ctx of denied){await assertFails(get(at(ctx,shared)));await assertFails(get(at(ctx,own)));}
    await assertFails(get(at(alice,'rooms/room-b/meta/sharedV1')));
    assert.deepEqual((await assertSucceeds(get(at(alice,own)))).val(),record);
    await assertSucceeds(get(at(bob,other)));
    for(const ctx of [bob,chief])await assertFails(get(at(ctx,own)));
    await assertFails(get(at(alice,other)));
    await assertFails(get(at(alice,'boardPrivateV1/room-a/alice')));
    await assertFails(set(at(alice,own),{...record,revision:2}));
    await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));
    const revoked=verified('alice');
    await assertFails(get(at(revoked,shared)));await assertFails(get(at(revoked,own)));
  }finally{await env.cleanup();}
});
