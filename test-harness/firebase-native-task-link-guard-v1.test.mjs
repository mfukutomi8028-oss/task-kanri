// Isolated synthetic RTDB Rules proof; never deploy or use live data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const room='rooms/room-a/',taskPath=room+'tasks/task-a',otherPath=room+'tasks/task-b';
const keys=['knowledgeId','nextRecurringTaskId','recurringParentId','operationId'];
const base={id:'task-a',title:'Before',createdBy:'Alice',createdAt:10,updatedBy:'Alice',revision:3,...Object.fromEntries(keys.map(k=>[k,k+'-legacy']))};
const other={id:'task-b',title:'Other',createdBy:'Alice',createdAt:11,updatedBy:'Alice',revision:2};
const next={...base,title:'After',revision:4},nextOther={...other,title:'Edited',revision:3};

test('ordinary task writes preserve historical link identity and creation time',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const editor=env.authenticatedContext('alice',{email_verified:true,firebase:{sign_in_provider:'password'}}).database();
  const reset=()=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:{displayName:'Alice',role:'editor',approved:true}}},rooms:{'room-a':{tasks:{'task-a':base,'task-b':other}}}}));
  const expect=async (a=base,b=other)=>admin(async db=>{assert.deepEqual((await get(ref(db,taskPath))).val(),a);assert.deepEqual((await get(ref(db,otherPath))).val(),b);});
  await t.test('normal edit retains link identities and permits absent or canonical empty legacy fields',async()=>{
   await reset();await assertSucceeds(set(ref(editor,taskPath),next));await assertSucceeds(set(ref(editor,otherPath),nextOther));await expect(next,nextOther);
   await reset();const normalized={...nextOther,...Object.fromEntries(keys.map(k=>[k,'']))};await assertSucceeds(set(ref(editor,otherPath),normalized));await expect(base,normalized);
  });
  await t.test('linked fields cannot be changed, cleared, deleted or newly forged by ordinary task writes',async()=>{
   await reset();for(const key of keys){
    for(const value of ['forged',''])await assertFails(set(ref(editor,taskPath),{...next,[key]:value}));
    const removed={...next};delete removed[key];await assertFails(set(ref(editor,taskPath),removed));
    await assertFails(set(ref(editor,otherPath),{...nextOther,[key]:'forged'}));
    await assertFails(update(ref(editor),{[taskPath+'/'+key]:null,[taskPath+'/revision']:4,[otherPath]:nextOther}));
   }await expect();
  });
  await t.test('creation timestamp cannot be altered or removed; rejection leaves other writes unchanged',async()=>{
   await reset();await assertFails(set(ref(editor,taskPath),{...next,createdAt:99}));
   const removed={...next};delete removed.createdAt;await assertFails(update(ref(editor),{[taskPath]:removed,[otherPath]:nextOther}));await expect();
  });
 }finally{await env.cleanup();}
});
