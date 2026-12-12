// Dedicated demo RTDB only. No live credentials or production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {commitFormalKnowledgeDelete} from '../board-knowledge-link-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const task={id:'t-1',title:'Task',revision:5,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,knowledgeId:'k-1',nextRecurringTaskId:'next-1',legacy:{keep:true},history:[{id:'h1',author:'Bob',text:'Original',createdAt:20}]};
const knowledge={id:'k-1',taskId:'t-1',title:'Guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:'Bob',createdAt:30,revision:3};
const entry={id:'h2',author:'Alice',text:'Unlinked',createdAt:40};
const taskPath='rooms/room-a/tasks/t-1',knowledgePath='rooms/room-a/knowledge/k-1',fencePath='rooms/room-a/knowledgeDeletionV1/k-1';
const fence={knowledgeRevision:3,taskId:'t-1',taskRevision:5,deletedBy:'Alice',deletedAt:40};
const nextTask={...task,knowledgeId:'',revision:6,updatedBy:'Alice',updatedAt:40,history:[...task.history,entry]};
const patch={[taskPath]:nextTask,[knowledgePath]:null,[fencePath]:fence};
const member=(displayName,role)=>({displayName,role,approved:true});
test('knowledge deletion is fenced by both authoritative revisions',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),viewer=who('viewer'),other=who('other');
  const reset=(source=task,item=knowledge,marker=null)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Viewer','viewer')},'room-b':{other:member('Other','editor')}},rooms:{'room-a':{...(source?{tasks:{'t-1':source}}:{}),...(item?{knowledge:{'k-1':item}}:{}),...(marker?{knowledgeDeletionV1:{'k-1':marker}}:{})},'room-b':{tasks:{'t-1':task},knowledge:{'k-1':knowledge}}}}));
  const expect=async (source=task,item=knowledge,marker=null)=>admin(async db=>{for(const [p,v] of [[taskPath,source],[knowledgePath,item],[fencePath,marker],['rooms/room-b/tasks/t-1',task],['rooms/room-b/knowledge/k-1',knowledge]])assert.deepEqual((await get(ref(db,p))).val(),v);});
  const write=(db,changes=patch)=>update(ref(db),changes);
  await t.test('canonical writer unlinks and deletes in a single update',async()=>{
   await reset();const result=await assertSucceeds(commitFormalKnowledgeDelete({scope,roomId:'room-a',db:alice,available:()=>true,knowledgeId:'k-1',expectedKnowledgeRevision:3,expectedTaskId:'t-1',expectedTaskRevision:5,currentKnowledge:knowledge,currentTask:task,now:40,appendHistory:h=>[...h,entry],firebaseModules:{ref,update}}));
   assert.equal(result.committed,true);await expect(nextTask,null,fence);
  });
  await t.test('stale confirmed knowledge or task cannot be deleted after a concurrent edit',async()=>{
   const newer={...knowledge,revision:4,action:'Newer procedure'};await reset(task,newer);await assertFails(write(alice));await expect(task,newer);
   const newerTask={...task,revision:6,title:'Newer task'};await reset(newerTask);await assertFails(write(alice));await expect(newerTask);
  });
  await t.test('missing leaves, malformed or forged fences, and standalone deletion fail without mutation',async()=>{
   await reset();for(const bad of [{[knowledgePath]:null},{[taskPath]:nextTask},{[fencePath]:fence},{[taskPath]:nextTask,[knowledgePath]:null},{[knowledgePath]:null,[fencePath]:fence},{[taskPath]:nextTask,[fencePath]:fence},{...patch,[fencePath]:{...fence,knowledgeRevision:2}},{...patch,[fencePath]:{...fence,taskRevision:4}},{...patch,[fencePath]:{...fence,deletedBy:'Bob'}},{...patch,[fencePath]:{...fence,deletedAt:41}},{...patch,[fencePath]:{...fence,extra:true}},{...patch,[fencePath]:{...fence,taskId:''}},{...patch,[taskPath]:{...nextTask,knowledgeId:'other'}}]){await assertFails(write(alice,bad));await expect();}
  });
  await t.test('unlinked and missing-task records delete only with a matching fence; inconsistent live backlinks are denied',async()=>{
   for(const taskId of ['', 't-1']){const item={...knowledge,taskId},marker={...fence,taskId,taskRevision:0};await reset(null,item);await assertSucceeds(write(alice,{[knowledgePath]:null,[fencePath]:marker}));await expect(null,null,marker);}
   const legacy={...knowledge};delete legacy.taskId;const marker={...fence,taskId:'',taskRevision:0};await reset(null,legacy);await assertSucceeds(write(alice,{[knowledgePath]:null,[fencePath]:marker}));await expect(null,null,marker);
   const inconsistent={...task,knowledgeId:'other'};await reset(inconsistent);await assertFails(write(alice,{[knowledgePath]:null,[fencePath]:{...fence,taskRevision:0}}));await expect(inconsistent);
  });
  await t.test('fence is immutable, unreadable to clients and prevents reuse of a deleted knowledge ID',async()=>{
   await reset();await assertSucceeds(write(alice));await expect(nextTask,null,fence);
   await assertFails(get(ref(alice,fencePath)));await assertFails(get(ref(alice,'rooms/room-a/knowledgeDeletionV1')));
   for(const v of [null,fence,{...fence,deletedAt:41}])await assertFails(set(ref(alice,fencePath),v));
   await assertFails(write(alice,{[taskPath]:{...nextTask,knowledgeId:'k-1',revision:7},[knowledgePath]:{...knowledge,author:'Alice',revision:1}}));await expect(nextTask,null,fence);
  });
  await t.test('unauthorized or revoked callers cannot delete or plant a fence',async()=>{
   await reset();for(const db of [viewer,other,who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),env.unauthenticatedContext().database()])await assertFails(write(db));await expect();
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice));await expect();
  });
 }finally{await env.cleanup();}
});
