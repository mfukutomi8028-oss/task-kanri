// Synthetic isolated Rules feasibility only; never use the generated rules live.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {planFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
import {deriveScheduleBatchProbeRules} from './native-login-schedule-batch-rules-probe-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const base=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const rules=deriveScheduleBatchProbeRules(base);
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Keep',relatedTaskId:'task-a',recurrenceSeriesId:'',recurrenceDate:'',createdAt:10,updatedAt:20,createdBy:'Bob',updatedBy:'Bob',revision:4};
const task={id:'task-a',title:'Task'};
const item=(src,id,day,series='series-a')=>({...src,id,startAt:day+'T01:00:00.000Z',endAt:day+'T02:00:00.000Z',recurrenceSeriesId:series,recurrenceDate:series?day:'',revision:0,createdAt:30,updatedAt:30,createdBy:'Alice',updatedBy:'Alice'});
const path='rooms/room-a/',sourcePath=path+'schedules/source',aPath=path+'schedules/a',bPath=path+'schedules/b',cPath=path+'schedules/c',batchPath=path+'scheduleBatchV1/series-a';
const plan=(src=source,sourceIsDraft=false,items=[item(src,'a','2026-12-14'),item(src,'b','2026-12-15')])=>{const result=planFormalScheduleBatch({scope,source:src,sourceIsDraft,items});assert.equal(result.ok,true);return result.patch;};
const patch=plan();
const member=(displayName,role,approved=true)=>({displayName,role,approved});
test('schedule batch receipt proof against derived candidate Rules',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice');
  const write=(db,p)=>update(ref(db),p);
  const reset=async({src=source,existing=null,fence=null}={})=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Alice','viewer'),revoked:member('Alice','editor',false)},'room-b':{other:member('Alice','editor')}},rooms:{'room-a':{tasks:{'task-a':task},schedules:{...(src?{source:src}:{}),...(existing?{b:existing}:{})},...(fence?{scheduleDeletionV1:{b:fence}}:{})},'room-b':{schedules:{source}}}}));
  const verify=async(expected={})=>admin(async db=>{
   for(const [p,v] of [[sourcePath,source],[aPath,null],[bPath,null],[cPath,null],[batchPath,null],...[...Object.entries(expected)].filter(([p])=>![sourcePath,aPath,bPath,cPath,batchPath].includes(p))])assert.deepEqual((await get(ref(db,p))).val(),Object.hasOwn(expected,p)?expected[p]:v,p);
   assert.deepEqual((await get(ref(db,path+'tasks/task-a'))).val(),task);
   assert.deepEqual((await get(ref(db,'rooms/room-b/schedules/source'))).val(),source);
  });
  await t.test('existing source copy creates every declared occurrence and leaves source and task untouched',async()=>{
   await reset();await assertSucceeds(write(alice,patch));await verify(patch);
   await assertFails(get(ref(alice,batchPath)));await assertFails(get(ref(alice,path+'scheduleBatchV1')));
  });
  await t.test('new form batch and independent single copy are supported',async()=>{
   const draft={...source,id:'draft',revision:0,relatedTaskId:''};const newBatch=plan(draft,true);
   await reset();await assertSucceeds(write(alice,newBatch));await verify(newBatch);
   await reset();const single=plan(source,false,[item(source,'a','2026-12-14','')]);await assertSucceeds(write(alice,single));await verify(single);
  });
  await t.test('ordinary independent creation is unchanged without a receipt',async()=>{
   await reset();const ordinary={...item({...source,relatedTaskId:''},'a','2026-12-14',''),revision:1};await assertSucceeds(write(alice,{[aPath]:ordinary}));await verify({[aPath]:ordinary});
  });
  await t.test('receipt and all declared members must be created together; no omitted or extra member',async()=>{
   await reset();
   for(const bad of [{[batchPath]:patch[batchPath]},{[aPath]:patch[aPath],[bPath]:patch[bPath]},{[aPath]:patch[aPath],[batchPath]:patch[batchPath]},{...patch,[cPath]:{...patch[bPath],id:'c',recurrenceDate:'2026-12-16',startAt:'2026-12-16T01:00:00.000Z',endAt:'2026-12-16T02:00:00.000Z'}},{...patch,[batchPath]:{...patch[batchPath],items:{a:'2026-12-14'}}},{...patch,[bPath]:{...patch[bPath],title:'Changed'}}]){await assertFails(write(alice,bad));await verify();}
  });
  await t.test('changed source, missing source, simultaneous source mutation, collision and tombstone reject all',async()=>{
   const changed={...source,revision:5};await reset({src:changed});await assertFails(write(alice,patch));await verify({[sourcePath]:changed});
   await reset({src:null});await assertFails(write(alice,patch));await verify({[sourcePath]:null});
   await reset();await assertFails(write(alice,{...patch,[sourcePath]:{...source,revision:5,updatedBy:'Alice'}}));await verify();
   const existing={...patch[bPath],title:'Existing',revision:2};await reset({existing});await assertFails(write(alice,patch));await verify({[bPath]:existing});
   const fence={scheduleRevision:3,deletedBy:'Alice',deletedAt:29};await reset({fence});await assertFails(write(alice,patch));await verify({[path+'scheduleDeletionV1/b']:fence});
  });
  await t.test('receipt is immutable and existing series cannot be appended or replayed',async()=>{
   await reset();await assertSucceeds(write(alice,patch));
   const extra={...patch[bPath],id:'c',recurrenceDate:'2026-12-16',startAt:'2026-12-16T01:00:00.000Z',endAt:'2026-12-16T02:00:00.000Z'};
   for(const bad of [patch,{[batchPath]:null},{[cPath]:extra},{[cPath]:extra,[batchPath]:{...patch[batchPath],items:{...patch[batchPath].items,c:'2026-12-16'}}}]){await assertFails(write(alice,bad));await verify(patch);}
  });
  await t.test('valid write shapes still require an approved editor in the exact room',async()=>{
   await reset();for(const db of [who('viewer'),who('other'),who('revoked'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()]){await assertFails(write(db,patch));await verify();}
   await assertFails(write(alice,{...patch,[batchPath]:{...patch[batchPath],actorUid:'other'}}));await verify();
  });
 }finally{await env.cleanup();}
});
