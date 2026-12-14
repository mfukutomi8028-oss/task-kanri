// Synthetic demo-only proof of migration-backed series deletion and read scope.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {ref,get,set,update} from 'firebase/database';
import {planLegacyScheduleSeries} from '../security/native-login-legacy-schedule-series-v1.mjs';
import {planFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
import {commitFormalScheduleSeriesDelete,readFormalScheduleSeriesReceipt} from '../board-schedule-series-delete-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const base='rooms/room-a/',legacy='copy-old',single='copy-single',native='native-batch-v1-new';
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'task-a',recurrenceSeriesId:'',recurrenceDate:'',createdBy:'Alice',updatedBy:'Alice',createdAt:10,updatedAt:10,revision:2};
const item=(id,date,series,revision=2)=>({...source,id,startAt:date+'T01:00:00.000Z',endAt:date+'T02:00:00.000Z',recurrenceSeriesId:series,recurrenceDate:date,revision});
function fixture(){
 const room={meta:{users:['Alice']},tasks:{'task-a':{id:'task-a',title:'Task'}},schedules:{source,a:item('a','2026-12-14',legacy),b:item('b','2026-12-15',legacy),c:item('c','2026-12-16',legacy),solo:item('solo','2026-12-17',single)}};
 const plan=planLegacyScheduleSeries(room);assert.equal(plan.status,'CLEAR');room.scheduleLegacySeriesV1=plan.manifests;
 const batch=planFormalScheduleBatch({scope,source,sourceIsDraft:false,items:[item('n1','2026-12-18',native,0),item('n2','2026-12-19',native,0)]});assert.equal(batch.ok,true);
 room.scheduleBatchV1={[native]:batch.patch[base+'scheduleBatchV1/'+native]};room.schedules.n1=batch.patch[base+'schedules/n1'];room.schedules.n2=batch.patch[base+'schedules/n2'];
 room.taskRefsV1={'task-a':{schedules:Object.fromEntries(Object.keys(room.schedules).map(id=>[id,true]))}};
 return room;
}
const member=(role,approved=true)=>({displayName:'Alice',role,approved});
const receiptPath=series=>base+'scheduleLegacySeriesV1/'+series;
function selection(room,id){const series=room.schedules[id].recurrenceSeriesId,rows=Object.values(room.schedules).filter(r=>r.recurrenceSeriesId===series).sort((a,b)=>a.recurrenceDate.localeCompare(b.recurrenceDate));return {kind:'schedule',collection:'schedules',selectedId:id,memberIds:rows.map(r=>r.id),fingerprints:Object.fromEntries(rows.map(r=>[r.id,{revision:r.revision}]))};}
function expected(room,id,mode,targets,now=40){
 const next=structuredClone(room),series=room.schedules[id].recurrenceSeriesId,receipt=room.scheduleLegacySeriesV1[series];
 const revisions=Object.fromEntries(Array.from({length:200},(_,i)=>['s'+i,room.schedules[receipt.slots['s'+i]]?.revision??0]));
 (next.scheduleSeriesDeleteV1??={})[id]={seriesId:series,actorUid:'alice',mode,deletedAt:now,revisions};
 for(const target of targets){(next.scheduleDeletionV1??={})[target]={scheduleRevision:room.schedules[target].revision,deletedBy:'Alice',deletedAt:now,seriesDeleteId:id};delete next.schedules[target];delete next.taskRefsV1['task-a'].schedules[target];}
 return next;
}
test('legacy series membership and exact receipt reads',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice');
  const reset=room=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('editor'),viewer:member('viewer'),revoked:member('editor',false)},'room-b':{outside:member('editor')}},rooms:{'room-a':room}}));
  const verify=room=>admin(async db=>assert.deepEqual((await get(ref(db,'rooms/room-a'))).val(),room));
  const read=seriesId=>readFormalScheduleSeriesReceipt({scope,roomId:scope.roomId,seriesId,db:alice,available:()=>true,firebaseModules:{ref,get}});
  const commit=(room,id,mode,receipt,now=40)=>commitFormalScheduleSeriesDelete({scope,roomId:scope.roomId,selection:selection(room,id),deleteScope:mode,currentSchedules:room.schedules,receipt,now,db:alice,available:()=>true,firebaseModules:{ref,update}});
  await t.test('approved editor can read exact legacy and native membership, never the collection',async()=>{
   const room=fixture();await reset(room);
   assert.deepEqual(await assertSucceeds(read(legacy)),room.scheduleLegacySeriesV1[legacy]);assert.deepEqual(await assertSucceeds(read(native)),room.scheduleBatchV1[native]);
   for(const path of [base+'scheduleLegacySeriesV1',base+'scheduleBatchV1','rooms/room-a'])await assertFails(get(ref(alice,path)));
   for(const db of [who('viewer'),who('outside'),who('revoked'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()])for(const path of [receiptPath(legacy),base+'scheduleBatchV1/'+native])await assertFails(get(ref(db,path)));
   await verify(room);
  });
  await t.test('legacy manifests cannot be created, replaced, appended or deleted by a client',async()=>{
   const room=fixture();await reset(room);const manifest=room.scheduleLegacySeriesV1[legacy];
   for(const patch of [{[receiptPath(legacy)]:null},{[receiptPath(legacy)]:{...manifest,firstId:'b'}},{[receiptPath('copy-forged')]:{...manifest,seriesId:'copy-forged'}},{[receiptPath(legacy)+'/items/extra']:{slot:'s3',date:'2026-12-20'}}]){await assertFails(update(ref(alice),patch));await verify(room);}
  });
  for(const [mode,ids] of [['one',['b']],['following',['b','c']],['all',['a','b','c']]])await t.test('migrated '+mode+' uses original IDs and protects unrelated records',async()=>{
   const room=fixture();await reset(room);const result=await assertSucceeds(commit(room,'b',mode,await read(legacy)));assert.deepEqual(result.deletedIds,ids);await verify(expected(room,'b',mode,ids));
  });
  await t.test('one surviving historical member remains deletable',async()=>{
   const room=fixture();await reset(room);const result=await assertSucceeds(commit(room,'solo','all',await read(single)));assert.deepEqual(result.deletedIds,['solo']);await verify(expected(room,'solo','all',['solo']));
  });
  await t.test('missing trusted inventory and changed retained revision reject the whole operation',async()=>{
   const room=fixture(),missing=structuredClone(room);delete missing.scheduleLegacySeriesV1[legacy];await reset(missing);
   await assertFails(commit(room,'b','all',room.scheduleLegacySeriesV1[legacy]));await verify(missing);
   const changed=structuredClone(room);changed.schedules.a.revision++;await reset(changed);
   await assertFails(commit(room,'b','following',room.scheduleLegacySeriesV1[legacy]));await verify(changed);
  });
  await t.test('legacy membership cannot be appended through a new batch receipt',async()=>{
   const room=fixture();await reset(room);
   const batch=planFormalScheduleBatch({scope,source,sourceIsDraft:false,items:[item('extra1','2026-12-20','native-batch-v1-extra',0),item('extra2','2026-12-21','native-batch-v1-extra',0)]});assert.equal(batch.ok,true);
   const patch=batch.patch,manifest=patch[base+'scheduleBatchV1/native-batch-v1-extra'];delete patch[base+'scheduleBatchV1/native-batch-v1-extra'];patch[base+'scheduleBatchV1/'+legacy]={...manifest,seriesId:legacy};for(const id of ['extra1','extra2'])patch[base+'schedules/'+id].recurrenceSeriesId=legacy;
   await assertFails(update(ref(alice),patch));await verify(room);
  });
 }finally{await env.cleanup();}
});
