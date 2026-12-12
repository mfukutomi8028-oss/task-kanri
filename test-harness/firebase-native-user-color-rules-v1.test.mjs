// Focused compatibility check for the corrected color validation; demo only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {encodeSharedColors} from '../board-shared-labels-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const path='rooms/room-a/meta/sharedV1';
const seed={users:{n_alice:{name:'Alice',position:0},n_chief:{name:'Chief',position:1}},userColors:{n_alice:{name:'Alice',color:'#123456'}},usersUpdatedAt:10,_revisions:{users:1,userColors:2,usersUpdatedAt:3}};
const revisions={usersUpdatedAt:12,'_revisions/users':2,'_revisions/userColors':3,'_revisions/usersUpdatedAt':4};
test('candidate Rules compile and retain color format and administrator checks',{timeout:120000},async()=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=uid=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'}});
  const chief=who('chief'),alice=who('alice');
  const target=ctx=>ref(ctx.database(),path);
  const reset=()=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{chief:{displayName:'Chief',approved:true,role:'admin'},alice:{displayName:'Alice',approved:true,role:'editor'}}},rooms:{'room-a':{meta:{sharedV1:seed}}}}));
  const patch=color=>({...revisions,'userColors/n_alice/color':color});
  for(const color of ['#abc',' #123456 ','rgb(1, 2, 3)','rgba(1, 2, 3, 0.5)',encodeSharedColors({Alice:'rgba(1,\t2,\n3,0.5)'}).n_alice.color]){
   await reset();await assertSucceeds(update(target(chief),patch(color)));
   assert.equal((await get(ref(chief.database(),path+'/userColors/n_alice/color'))).val(),color);
  }
  await reset();
  for(const color of ['#xyy','url(x)','#a b c','rgba(1,2,3,2)','rgba(1,\t2,3,0.5)','rgb(1,2,3);url(x)',3])await assertFails(update(target(chief),patch(color)));
  await assertFails(update(target(alice),patch('#abc')));
  const after=await admin(async db=>(await get(ref(db,path))).val());assert.deepEqual(after,seed);
 }finally{await env.cleanup();}
});
