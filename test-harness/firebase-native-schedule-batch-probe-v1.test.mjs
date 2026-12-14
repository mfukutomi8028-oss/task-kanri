// Synthetic isolated verification of the actual candidate schedule Rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {planFormalScheduleBatch,commitFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const base=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const rules=base;
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Keep',relatedTaskId:'task-a',recurrenceSeriesId:'',recurrenceDate:'',createdAt:10,updatedAt:20,createdBy:'Bob',updatedBy:'Bob',revision:4};
const task={id:'task-a',title:'Task'};
const item=(src,id,day,series='native-batch-v1-a')=>({...src,id,startAt:day+'T01:00:00.000Z',endAt:day+'T02:00:00.000Z',recurrenceSeriesId:series,recurrenceDate:series?day:'',revision:0,createdAt:30,updatedAt:30,createdBy:'Alice',updatedBy:'Alice'});
const path='rooms/room-a/',sourcePath=path+'schedules/source',aPath=path+'schedules/a',bPath=path+'schedules/b',cPath=path+'schedules/c',batchPath=path+'scheduleBatchV1/native-batch-v1-a';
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
  const reset=async({src=source,existing=null,fence=null}={})=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Alice','viewer'),revoked:member('Alice','editor',false)},'room-b':{other:member('Alice','editor')}},rooms:{'room-a':{tasks:{'task-a':task},schedules:{...(src?{source:src}:{}),...(existing?{b:existing}:{})},...((src||existing)?{taskRefsV1:{'task-a':{schedules:{...(src?{source:true}:{}),...(existing?{b:true}:{})}}}}:{}),...(fence?{scheduleDeletionV1:{b:fence}}:{})},'room-b':{schedules:{source}}}}));
  const verify=async(expected={})=>admin(async db=>{
   for(const [p,v] of [[sourcePath,source],[aPath,null],[bPath,null],[cPath,null],[batchPath,null],...[...Object.entries(expected)].filter(([p])=>![sourcePath,aPath,bPath,cPath,batchPath].includes(p))])assert.deepEqual((await get(ref(db,p))).val(),Object.hasOwn(expected,p)?expected[p]:v,p);
   assert.deepEqual((await get(ref(db,path+'tasks/task-a'))).val(),task);
   assert.deepEqual((await get(ref(db,'rooms/room-b/schedules/source'))).val(),source);
  });
  await t.test('existing source copy creates every declared occurrence and leaves source and task untouched',async()=>{
   await reset();
   const committed=await assertSucceeds(commitFormalScheduleBatch({scope,roomId:scope.roomId,source,sourceIsDraft:false,items:[item(source,'a','2026-12-14'),item(source,'b','2026-12-15')],db:alice,available:()=>true,firebaseModules:{ref,update}}));
   assert.deepEqual(committed,{committed:true,createdIds:['a','b'],affectedPaths:[aPath,bPath,batchPath,path+'taskRefsV1/task-a/schedules/a',path+'taskRefsV1/task-a/schedules/b']});await verify(patch);
   assert.deepEqual((await assertSucceeds(get(ref(alice,batchPath)))).val(),patch[batchPath]);await assertFails(get(ref(alice,path+'scheduleBatchV1')));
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
   for(const bad of [{[batchPath]:patch[batchPath]},{[aPath]:patch[aPath],[bPath]:patch[bPath]},{[aPath]:patch[aPath],[batchPath]:patch[batchPath]},{...patch,[cPath]:{...patch[bPath],id:'c',recurrenceDate:'2026-12-16',startAt:'2026-12-16T01:00:00.000Z',endAt:'2026-12-16T02:00:00.000Z'}},{...patch,[batchPath]:{...patch[batchPath],items:{a:patch[batchPath].items.a}}},{...patch,[bPath]:{...patch[bPath],title:'Changed'}}]){await assertFails(write(alice,bad));await verify();}
  });
  await t.test('reserved namespaces and reciprocal slot/date indexes reject crafted writes',async()=>{
   const receipt=patch[batchPath];
   const legacySeries='copy-old';
   const legacyPatch={[aPath]:{...patch[aPath],recurrenceSeriesId:legacySeries},[bPath]:{...patch[bPath],recurrenceSeriesId:legacySeries},[path+'scheduleBatchV1/'+legacySeries]:{...receipt,seriesId:legacySeries}};
   const legacySource={...source,recurrenceSeriesId:legacySeries,recurrenceDate:'2026-12-13'};
   await reset({src:legacySource});await assertFails(write(alice,legacyPatch));await verify({[sourcePath]:legacySource,[path+'scheduleBatchV1/'+legacySeries]:null});
   await reset();
   const duplicateDate={...patch,[bPath]:{...patch[bPath],recurrenceDate:patch[aPath].recurrenceDate},[batchPath]:{...receipt,items:{...receipt.items,b:{...receipt.items.b,date:receipt.items.a.date}},days:{[receipt.items.a.date]:'a'}}};
   const badReceipts=[{...receipt,slots:{...receipt.slots,s2:'a'}},{...receipt,slots:{s0:'a',s1:'b',s200:'b'}},{...receipt,items:{...receipt.items,b:{...receipt.items.b,slot:'s0'}}},{...receipt,days:{...receipt.days,'2026-12-16':'a'}},{...receipt,items:{...receipt.items,b:{...receipt.items.b,extra:true}}}];
   for(const bad of [duplicateDate,...badReceipts.map(value=>({...patch,[batchPath]:value}))]){await assertFails(write(alice,bad));await verify();}
   const reservedId='native-batch-v1-reserved',ordinary={...item({...source,relatedTaskId:''},reservedId,'2026-12-14',''),revision:1};
   await assertFails(write(alice,{[path+'schedules/'+reservedId]:ordinary}));await verify({[path+'schedules/'+reservedId]:null});
  });
  await t.test('exactly 200 targets can commit; a fully indexed 201st target cannot',async()=>{
   const targets=Array.from({length:200},(_,i)=>item(source,'target-'+i,new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10)));
   const allowed=plan(source,false,targets),receipt=allowed[batchPath];
   const extra={...item(source,'target-200','2027-07-20'),revision:1};
   const denied={...allowed,[path+'schedules/'+extra.id]:extra,[path+'taskRefsV1/task-a/schedules/'+extra.id]:true,[batchPath]:{...receipt,items:{...receipt.items,[extra.id]:{slot:'s200',date:extra.recurrenceDate}},slots:{...receipt.slots,s200:extra.id},days:{...receipt.days,[extra.recurrenceDate]:extra.id}}};
   await reset();await assertFails(write(alice,denied));
   await admin(async db=>{assert.deepEqual((await get(ref(db,path+'schedules'))).val(),{source});assert.equal((await get(ref(db,batchPath))).exists(),false);});
   await assertSucceeds(write(alice,allowed));
   await admin(async db=>{const saved=(await get(ref(db,path+'schedules'))).val();assert.equal(Object.keys(saved).length,201);assert.deepEqual(saved.source,source);assert.deepEqual(saved['target-199'],allowed[path+'schedules/target-199']);assert.deepEqual((await get(ref(db,batchPath))).val(),receipt);});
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
   for(const bad of [patch,{[batchPath]:null},{[cPath]:extra},{[cPath]:extra,[batchPath]:{...patch[batchPath],items:{...patch[batchPath].items,c:{slot:'s2',date:'2026-12-16'}},slots:{...patch[batchPath].slots,s2:'c'},days:{...patch[batchPath].days,'2026-12-16':'c'}}}]){await assertFails(write(alice,bad));await verify(patch);}
  });
  await t.test('valid write shapes still require an approved editor in the exact room',async()=>{
   await reset();for(const db of [who('viewer'),who('other'),who('revoked'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()]){await assertFails(write(db,patch));await verify();}
   await assertFails(write(alice,{...patch,[batchPath]:{...patch[batchPath],actorUid:'other'}}));await verify();
  });
 }finally{await env.cleanup();}
});
