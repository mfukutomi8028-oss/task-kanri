// Isolated synthetic RTDB only; never connect to a live board.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {commitFormalKnowledgeLink} from '../board-knowledge-link-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const task={id:'t-1',title:'Task',revision:4,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,knowledgeId:'',nextRecurringTaskId:'next-1',legacy:{keep:true},history:[{id:'h1',author:'Bob',text:'Original',createdAt:20}]};
const item={id:'k-1',taskId:'t-1',title:'Guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:'Alice',createdAt:30,revision:0};
const entry={id:'h2',author:'Alice',text:'Knowledge linked',createdAt:30};
const taskPath='rooms/room-a/tasks/t-1',knowledgePath='rooms/room-a/knowledge/k-1';
const nextTask={...task,knowledgeId:'k-1',revision:5,updatedBy:'Alice',updatedAt:30,history:[...task.history,entry]},nextKnowledge={...item,revision:1};
const patch={[taskPath]:nextTask,[knowledgePath]:nextKnowledge};
const member=(displayName,role)=>({displayName,role,approved:true});

test('atomic native knowledge creation contract',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),viewer=who('viewer'),outsider=who('outsider');
  const reset=(source=task,knowledge=null)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Viewer','viewer')},'room-b':{outsider:member('Outsider','editor')}},rooms:{'room-a':{tasks:{'t-1':source},...(knowledge?{knowledge:{'k-1':knowledge}}:{})}}}));
  const expect=async (source=task,knowledge=null)=>admin(async db=>{assert.deepEqual((await get(ref(db,taskPath))).val(),source);assert.deepEqual((await get(ref(db,knowledgePath))).val(),knowledge);});
  const write=(db,changes=patch)=>update(ref(db),changes);
  await t.test('canonical writer creates both records and allows subsequent ordinary knowledge edit',async()=>{
   await reset();assert.equal((await assertSucceeds(commitFormalKnowledgeLink({scope,roomId:'room-a',db:alice,available:()=>true,currentTask:task,expectedTaskRevision:4,currentKnowledge:null,item,now:30,appendHistory:h=>[...h,entry],firebaseModules:{ref,update}}))).committed,true);
   await expect(nextTask,nextKnowledge);const edited={...nextKnowledge,action:'Updated procedure',revision:2};await assertSucceeds(set(ref(alice,knowledgePath),edited));await expect(nextTask,edited);
  });
  await t.test('partial writes, stale revisions, mismatched backlinks and forged author fail atomically',async()=>{
   await reset();for(const bad of [{[taskPath]:nextTask},{[knowledgePath]:nextKnowledge},{...patch,[taskPath]:{...nextTask,revision:4}},{...patch,[knowledgePath]:{...nextKnowledge,taskId:'other'}},{...patch,[knowledgePath]:{...nextKnowledge,author:'Bob'}},{...patch,[knowledgePath]:{...nextKnowledge,revision:2}},{...patch,[taskPath]:{...nextTask,knowledgeId:'different'}},{...patch,[knowledgePath]:{...nextKnowledge,action:''}}]){await assertFails(write(alice,bad));await expect();}
  });
  await t.test('existing link and occupied ID cannot be replaced; absent legacy link can be created',async()=>{
   const linked={...task,knowledgeId:'other'};await reset(linked);await assertFails(write(alice));await expect(linked);
   const occupied={...nextKnowledge,taskId:'other'};await reset(task,occupied);await assertFails(write(alice));await expect(task,occupied);
   const old={...task};delete old.knowledgeId;await reset(old);await assertSucceeds(write(alice));await expect(nextTask,nextKnowledge);
  });
  await t.test('unapproved accounts and unverified identities cannot create links',async()=>{
   await reset();for(const db of [viewer,outsider,who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),env.unauthenticatedContext().database()])await assertFails(write(db));await expect();
   await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(write(alice));await expect();
  });
  await t.test('unsafe deletion or clearing of a live relation remains blocked',async()=>{
   await reset(nextTask,nextKnowledge);await assertFails(write(alice,{[taskPath]:{...nextTask,revision:6,knowledgeId:''},[knowledgePath]:null}));await expect(nextTask,nextKnowledge);
  });
 }finally{await env.cleanup();}
});
