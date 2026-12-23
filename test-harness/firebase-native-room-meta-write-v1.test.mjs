// Synthetic Rules only; do not load production credentials or configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)
  throw Error('Run only with the dedicated demo database emulator');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const shared='rooms/room-a/meta/sharedV1';
const membership='boardAccessV1/room-a/';
const account=(displayName,role,approved=true)=>({displayName,role,approved});
const seed={users:['Alice','Bob','Chief','Backup'],categories:['IT'],roomName:'Original',roomNameUpdatedAt:10,_revisions:{roomName:2,roomNameUpdatedAt:4,categories:7}};
const first={roomName:'Updated',roomNameUpdatedAt:11,'_revisions/roomName':3,'_revisions/roomNameUpdatedAt':5};
const second={roomName:'Next',roomNameUpdatedAt:12,'_revisions/roomName':4,'_revisions/roomNameUpdatedAt':6};

test('native shared room-name write contract with revision pairs and role isolation',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const privileged=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const at=(ctx,path)=>ref(ctx.database(),path);
    const chief=who('chief'),backup=who('backup'),alice=who('alice'),bob=who('bob');
    const denied=[alice,bob,who('retired'),who('outsider'),who('chief',{email_verified:false}),who('chief',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()];
    const restore=()=>privileged(db=>set(ref(db),{
      boardAccessV1:{'room-a':{alice:account('Alice','editor'),bob:account('Bob','viewer'),chief:account('Chief','admin'),backup:account('Backup','admin'),retired:account('Retired','admin',false)},'room-b':{chief:account('Chief','viewer')}},
      rooms:{'room-a':{meta:{sharedV1:seed,statusesByUser:{Bob:['Private']}},tasks:{t1:{title:'Keep'}}},'room-b':{meta:{sharedV1:seed}}},
      boardPrivateV1:{'room-a':{alice:{statusSettings:{statuses:['Private'],revision:1,updatedAt:10}}}}
    }));
    const readShared=async()=>{let value;await privileged(async db=>{value=(await get(ref(db,shared))).val();});return value;};
    await t.test('only verified approved room admin may advance the complete revision pair',async()=>{
      await restore();
      for(const ctx of denied)await assertFails(update(at(ctx,shared),first));
      await assertFails(update(at(chief,'rooms/room-b/meta/sharedV1'),first));
      await assertSucceeds(update(at(chief,shared),first));
      const expected={...seed,roomName:'Updated',roomNameUpdatedAt:11,_revisions:{...seed._revisions,roomName:3,roomNameUpdatedAt:5}};
      assert.deepEqual(await readShared(),expected);
      assert.deepEqual((await assertSucceeds(get(at(alice,shared)))).val(),expected);
    });
    await t.test('stale, missing, fractional, skipped or deleted revision values are denied',async()=>{
      await restore();await assertSucceeds(update(at(chief,shared),first));
      const expected=await readShared();
      for(const patch of [first,{...second,'_revisions/roomName':5},{...second,'_revisions/roomNameUpdatedAt':5},{...second,'_revisions/roomName':3.5},{...second,'_revisions/roomNameUpdatedAt':null},{...second,'_revisions/roomName':'4'},{roomName:'Without revisions'}, {'_revisions/roomName':4},{'_revisions/roomName':4,'_revisions/roomNameUpdatedAt':6}]){
        await assertFails(update(at(chief,shared),patch));
      }
      assert.deepEqual(await readShared(),expected);
    });
    await t.test('schema denies invalid room name, timestamp and direct child/parent writes',async()=>{
      await restore();
      for(const patch of [{...first,roomName:null},{...first,roomName:3},{...first,roomName:'x'.repeat(31)},{...first,roomName:'bad\nname'},{...first,roomNameUpdatedAt:null},{...first,roomNameUpdatedAt:-1},{...first,roomNameUpdatedAt:1.5}])await assertFails(update(at(chief,shared),patch));
      await assertFails(set(at(chief,shared+'/roomName'),'direct'));
      await assertFails(set(at(chief,shared+'/_revisions'),{roomName:3,roomNameUpdatedAt:5}));
      await assertFails(set(at(chief,shared),{...seed,roomName:'parent',_revisions:{roomName:3,roomNameUpdatedAt:5,categories:7}}));
      await assertFails(set(at(chief,shared),null));
      await assertFails(get(at(chief,'rooms/room-a/meta')));
      assert.deepEqual(await readShared(),seed);
    });
    await t.test('atomic rejection protects legacy, membership, private and unrelated shared records',async()=>{
      await restore();
      for(const extra of [{users:['Chief']},{categories:['Changed']},{taskTemplates:[{id:'forged'}]},{statusesByUser:{Bob:['secret']}},{unexpected:'x'},{'_revisions/categories':8}]){
        await assertFails(update(at(chief,shared),{...first,...extra}));
      }
      for(const path of [membership+'alice/role','rooms/room-a/meta/roomName','rooms/room-a/meta/statusesByUser/Bob','boardPrivateV1/room-a/alice/statusSettings/revision']){
        const rootPatch=Object.fromEntries(Object.entries(first).map(([key,value])=>[shared+'/'+key,value]));
        rootPatch[path]='forged';await assertFails(update(ref(chief.database()),rootPatch));
      }
      assert.deepEqual(await readShared(),seed);
      await assertSucceeds(update(at(chief,shared),first));
      await privileged(async db=>{
        assert.equal((await get(ref(db,membership+'alice/role'))).val(),'editor');
        assert.deepEqual((await get(ref(db,'rooms/room-a/meta/statusesByUser/Bob'))).val(),['Private']);
        assert.equal((await get(ref(db,'rooms/room-a/tasks/t1/title'))).val(),'Keep');
      });
    });
    await t.test('two administrators racing on the same revision pair cannot both commit',async()=>{
      await restore();
      const results=await Promise.allSettled([update(at(chief,shared),first),update(at(backup,shared),{...first,roomName:'Rival'})]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal(results.filter(r=>r.status==='rejected').length,1);
      const result=await readShared();assert.ok(['Updated','Rival'].includes(result.roomName));
      assert.equal(result._revisions.roomName,3);assert.equal(result._revisions.roomNameUpdatedAt,5);
    });
    await t.test('initial missing revisions, clear-name semantics and revoked membership',async()=>{
      await restore();
      await privileged(db=>set(ref(db,shared),{users:seed.users,categories:['IT']}));
      await assertSucceeds(update(at(chief,shared),{roomName:'',roomNameUpdatedAt:1,'_revisions/roomName':1,'_revisions/roomNameUpdatedAt':1}));
      assert.equal((await readShared()).roomName,'');
      await privileged(db=>set(ref(db,membership+'chief/approved'),false));
      const revoked=who('chief');
      await assertFails(update(at(revoked,shared),{roomName:'Denied',roomNameUpdatedAt:2,'_revisions/roomName':2,'_revisions/roomNameUpdatedAt':2}));
      await assertFails(get(at(revoked,shared)));
    });
  }finally{await env.cleanup();}
});
