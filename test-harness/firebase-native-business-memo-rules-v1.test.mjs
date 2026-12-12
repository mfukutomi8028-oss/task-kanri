// Dedicated emulator only. No production credentials or deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,runTransaction,onValue} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const parent='rooms/room-a/businessMemos',path=parent+'/memo-a';
const base={id:'memo-a',revision:3,title:'Memo',body:'Procedure',category:'\u305d\u306e\u4ed6',tags:['guide'],pinned:false,paperColor:'ivory',createdBy:'Bob',createdAt:100,updatedBy:'Bob',updatedAt:101,bodyFormat:{text:'Procedure',runs:[{start:0,end:9,flags:1,color:'blue'}]}};
const next={...base,title:'Edited',updatedAt:102,updatedBy:'Alice',revision:4};
const member=(displayName,role)=>({displayName,role,approved:true});
test('ordinary business memo writes and paired stationery changes',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),chief=who('chief'),viewer=who('viewer'),other=who('other'),unverified=who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),anonymous=who('alice',{email_verified:true,firebase:{sign_in_provider:'anonymous'}});
  const seed={boardAccessV1:{'room-a':{alice:member('Alice','editor'),chief:member('Chief','admin'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{businessMemos:{'memo-a':base}},'room-b':{businessMemos:{'memo-a':base}}}};
  const reset=()=>admin(db=>set(ref(db),seed));
  const expect=expected=>admin(async db=>{assert.deepEqual((await get(ref(db,path))).val(),expected);});
  const target=db=>ref(db,path),write=(db,value)=>set(target(db),value),patch=(db,fields)=>update(target(db),fields);
  await t.test('approved editor creates and edits formatted record; admin can edit',async()=>{
   await reset();const create={...base,id:'memo-new',createdBy:'Alice',updatedBy:'Alice',revision:1};await assertSucceeds(set(ref(alice,parent+'/memo-new'),create));
   let stop;
   try{await new Promise((resolve,reject)=>{stop=onValue(target(alice),()=>resolve(),reject);});const result=await assertSucceeds(runTransaction(target(alice),current=>current?.revision===3?next:undefined,{applyLocally:false}));assert.equal(result.committed,true);}finally{if(stop)stop();}
   await expect(next);await admin(async db=>{assert.deepEqual((await get(ref(db,parent+'/memo-new'))).val(),create);});
   const edited={...next,pinned:true,updatedBy:'Chief',revision:5};await assertSucceeds(write(chief,edited));await expect(edited);
  });
  await t.test('paper color changes retain every content field and require next revision',async()=>{
   await reset();await assertSucceeds(patch(alice,{paperColor:'sky',revision:4}));const colored={...base,paperColor:'sky',revision:4};await expect(colored);
   await assertFails(patch(alice,{paperColor:'mint',revision:4}));await assertFails(patch(alice,{paperColor:'mint'}));await assertFails(patch(alice,{revision:5}));await assertFails(patch(alice,{paperColor:'invalid',revision:5}));await expect(colored);
  });
  await t.test('paired color privilege cannot alter content or spoof actor',async()=>{
   await reset();await assertFails(patch(alice,{paperColor:'mint',revision:4,title:'Forged'}));await assertFails(patch(alice,{paperColor:'mint',revision:4,updatedAt:999}));await assertFails(patch(alice,{paperColor:'mint',revision:4,bodyFormat:null}));await expect(base);
  });
  await t.test('invalid identity, revisions, data and deletion are denied',async()=>{
   await reset();for(const changes of [{revision:3},{revision:5},{createdBy:'Alice'},{createdAt:200},{updatedBy:'Bob'},{id:'different'},{title:''},{body:''},{body:'x'.repeat(6001)},{category:'unknown'},{pinned:'yes'},{extra:true},{bodyFormat:{text:'Different',runs:[{start:0,end:4,flags:1}]}},{bodyFormat:{text:base.body,runs:[{start:2,end:99,flags:1}]}},{bodyFormat:{text:base.body,runs:[{start:0,end:3,color:'unsafe'}]}}])await assertFails(write(alice,{...next,...changes}));
   await assertFails(patch(alice,{body:'Changed text',updatedBy:'Alice',revision:4}));
   await assertFails(write(alice,null));await assertFails(set(ref(alice,parent),{'memo-a':next}));await assertFails(set(ref(alice,'rooms/room-a'),{businessMemos:{'memo-a':next}}));await expect(base);
  });
  await t.test('all writes are denied for unauthorized accounts and after suspension',async()=>{
   await reset();for(const db of [viewer,other,unverified,anonymous,env.unauthenticatedContext().database()]){await assertFails(write(db,next));await assertFails(patch(db,{paperColor:'mint',revision:4}));}await assertFails(set(ref(alice,'rooms/room-b/businessMemos/memo-a'),next));
   await get(target(alice));await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice,next));await assertFails(patch(alice,{paperColor:'mint',revision:4}));await expect(base);
  });
 }finally{await env.cleanup();}
});
