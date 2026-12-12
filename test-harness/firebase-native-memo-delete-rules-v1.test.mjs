// Dedicated synthetic RTDB only. No production credentials or deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const source=readFileSync(new URL('../workspace-memo-v539.js',import.meta.url),'utf8');
const base={id:'memo-a',revision:3,title:'Memo',body:'Procedure',category:'\u305d\u306e\u4ed6',tags:['guide'],pinned:false,paperColor:'ivory',createdBy:'Bob',createdAt:100,updatedBy:'Bob',updatedAt:101};
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const room='rooms/room-a/',path=room+'businessMemos/memo-a',fencePath=room+'memoDeletionV1/memo-a';
const fence={memoRevision:3,deletedBy:'Alice',deletedAt:200},patch={[path]:null,[fencePath]:fence};
const member=(displayName,role)=>({displayName,role,approved:true});

test('native memo deletion is atomic and revision-fenced',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),viewer=who('viewer'),other=who('other');
  const reset=(record=base,marker=null)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{...(record?{businessMemos:{'memo-a':record}}:{}),...(marker?{memoDeletionV1:{'memo-a':marker}}:{})},'room-b':{businessMemos:{'memo-a':base}}}}));
  const expect=async (record=base,marker=null)=>admin(async db=>{for(const [p,v] of [[path,record],[fencePath,marker],['rooms/room-b/businessMemos/memo-a',base]])assert.deepEqual((await get(ref(db,p))).val(),v);});
  const write=(db,changes=patch)=>update(ref(db),changes);
  await t.test('canonical repository commits both leaves without touching the other room',async()=>{
   await reset();const state={db:alice,roomId:'room-a',online:true,memosLoaded:true,memos:{'memo-a':base}};
   const root={};vm.runInNewContext(source,{window:root,Date:{now:()=>200}});
   const noLegacy=()=>{throw Error('unexpected legacy fallback');};
   const repo=root.WorkBoardMemoPersistenceV539.create({getFeatureState:()=>state,formalScope:scope,canWriteFormal:()=>true,ensureFirebase:noLegacy,finiteRevision:noLegacy,persistLocalMemos:noLegacy,renderMemoView:noLegacy,firebaseModules:{ref,update}});
   assert.equal(await repo.remove('memo-a',3),true);await expect(null,fence);
  });
  await t.test('content or stationery changed after confirmation prevents deletion',async()=>{
   await reset();const changed={...base,body:'Newer',updatedBy:'Alice',updatedAt:102,revision:4};await assertSucceeds(set(ref(alice,path),changed));await assertFails(write(alice));await expect(changed);
   await reset();await assertSucceeds(update(ref(alice,path),{paperColor:'sky',revision:4}));await assertFails(write(alice));await expect({...base,paperColor:'sky',revision:4});
  });
  await t.test('missing or forged fence and partial operations are rejected',async()=>{
   await reset();for(const bad of [{[path]:null},{[fencePath]:fence},{...patch,[fencePath]:{...fence,memoRevision:2}},{...patch,[fencePath]:{...fence,deletedBy:'Bob'}},{...patch,[fencePath]:{...fence,deletedAt:0}},{...patch,[fencePath]:{...fence,extra:true}}]){await assertFails(write(alice,bad));await expect();}
  });
  await t.test('permanent fence cannot be read, altered or removed and prevents ID recreation',async()=>{
   await reset();await assertSucceeds(write(alice));await assertFails(get(ref(alice,fencePath)));await assertFails(get(ref(alice,room+'memoDeletionV1')));
   for(const marker of [null,fence,{...fence,deletedAt:201}])await assertFails(set(ref(alice,fencePath),marker));
   await assertFails(set(ref(alice,path),{...base,revision:1,createdBy:'Alice',updatedBy:'Alice'}));await expect(null,fence);
  });
  await t.test('unauthorized, unverified, anonymous and revoked users cannot delete',async()=>{
   await reset();for(const db of [viewer,other,who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext().database()])await assertFails(write(db));await expect();
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice));await expect();
  });
 }finally{await env.cleanup();}
});
