// Isolated proof of the exact selected set, not a production delete command.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {ref,get,set,update} from 'firebase/database';
import {planFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
import {commitFormalScheduleSeriesDelete} from '../board-schedule-series-delete-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const seriesId='native-batch-v1-a',base='rooms/room-a/';
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'task-a',recurrenceSeriesId:'',recurrenceDate:'',createdBy:'Bob',updatedBy:'Bob',createdAt:10,updatedAt:20,revision:4};
const item=(id,date)=>({...source,id,startAt:date+'T01:00:00.000Z',endAt:date+'T02:00:00.000Z',recurrenceSeriesId:seriesId,recurrenceDate:date,revision:0,createdBy:'Alice',updatedBy:'Alice',createdAt:30,updatedAt:30});
const member=(displayName,role,approved=true)=>({displayName,role,approved});
function fixture(items=[item('a','2026-12-14'),item('b','2026-12-15'),item('c','2026-12-16')]){
 const plan=planFormalScheduleBatch({scope,source,sourceIsDraft:false,items});assert.equal(plan.ok,true);
 return {tasks:{'task-a':{id:'task-a',title:'Task'}},schedules:{source,other:{...item('other','2026-12-17'),recurrenceSeriesId:'copy-old',revision:1},...Object.fromEntries(items.map((r,i)=>[r.id,{...r,revision:i+2}]))},scheduleBatchV1:{[seriesId]:plan.patch[base+'scheduleBatchV1/'+seriesId]},taskRefsV1:{'task-a':{schedules:Object.fromEntries(['source','other',...items.map(r=>r.id)].map(id=>[id,true]))}}};
}
const selection=(room,id)=>{const members=Object.values(room.schedules).filter(r=>r.recurrenceSeriesId===seriesId).sort((a,b)=>a.recurrenceDate.localeCompare(b.recurrenceDate));return {kind:'schedule',collection:'schedules',selectedId:id,memberIds:members.map(r=>r.id),fingerprints:Object.fromEntries(members.map(r=>[r.id,{revision:r.revision}]))};};
const opPath=id=>base+'scheduleSeriesDeleteV1/'+id;
const rowPath=id=>base+'schedules/'+id;
const fencePath=id=>base+'scheduleDeletionV1/'+id;
const edgePath=id=>base+'taskRefsV1/task-a/schedules/'+id;
function patchFor(room,selectedId,mode,targets,now=40){
 const receipt=room.scheduleBatchV1[seriesId],revisions=Object.fromEntries(Array.from({length:200},(_,i)=>['s'+i,room.schedules[receipt.slots['s'+i]]?.revision??0]));
 const patch={[opPath(selectedId)]:{seriesId,actorUid:'alice',mode,deletedAt:now,revisions}};
 for(const id of targets){patch[rowPath(id)]=null;patch[edgePath(id)]=null;patch[fencePath(id)]={scheduleRevision:room.schedules[id].revision,deletedBy:'Alice',deletedAt:now,seriesDeleteId:selectedId};}
 return patch;
}
function after(room,patch){
 const next=structuredClone(room);
 for(const [path,value] of Object.entries(patch)){
  const [group,id,,scheduleId]=path.slice(base.length).split('/');
  if(group==='taskRefsV1'){delete next.taskRefsV1[id].schedules[scheduleId];continue;}
  if(value===null)delete next[group][id];else (next[group]??={})[id]=value;
 }
 return next;
}
test('complete schedule-series deletion witness against candidate Rules',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),otherRoom={schedules:{source}};
  const reset=room=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Alice','viewer'),revoked:member('Alice','editor',false)},'room-b':{outside:member('Alice','editor')}},rooms:{'room-a':room,'room-b':otherRoom}}));
  const verify=expected=>admin(async db=>{assert.deepEqual((await get(ref(db,'rooms/room-a'))).val(),expected);assert.deepEqual((await get(ref(db,'rooms/room-b'))).val(),otherRoom);});
  const send=(db,patch)=>update(ref(db),patch);
  const commit=(room,id,mode,now=40)=>commitFormalScheduleSeriesDelete({scope,roomId:scope.roomId,selection:selection(room,id),deleteScope:mode,currentSchedules:room.schedules,receipt:room.scheduleBatchV1[seriesId],now,db:alice,available:()=>true,firebaseModules:{ref,update}});
  for(const [mode,ids] of [['one',['b']],['following',['b','c']],['all',['a','b','c']]])await t.test('acknowledged '+mode+' preserves source, related task and unrelated series',async()=>{
   const room=fixture(),expected=patchFor(room,'b',mode,ids);await reset(room);
   const result=await assertSucceeds(commit(room,'b',mode));assert.deepEqual(result.deletedIds,ids);await verify(after(room,expected));
   await assertFails(get(ref(alice,opPath('b'))));
  });
  await t.test('missing or extra targets, absent witness, invalid slot and forged fence reject atomically',async()=>{
   const room=fixture(),full=patchFor(room,'b','all',['a','b','c']),single=patchFor(room,'b','one',['b']);
   const omit={...full};delete omit[rowPath('c')];delete omit[fencePath('c')];
   const missing=structuredClone(full);delete missing[opPath('b')].revisions.s199;
   const extra=structuredClone(full);extra[opPath('b')].revisions.s200=0;
   const noOp={...single};delete noOp[opPath('b')];
   const forged={...single,[fencePath('b')]:{...single[fencePath('b')],seriesDeleteId:'a'}};
   const unrelated={...single,[rowPath('other')]:null,[fencePath('other')]:{scheduleRevision:1,deletedBy:'Alice',deletedAt:40,seriesDeleteId:'b'}};
   for(const bad of [omit,missing,extra,noOp,forged,unrelated,{[opPath('b')]:full[opPath('b')]},{...single,[rowPath('a')]:null,[fencePath('a')]:full[fencePath('a')]}]){await reset(room);await assertFails(send(alice,bad));await verify(room);}
  });
  await t.test('a changed target or retained member invalidates the confirmed revisions',async()=>{
   const room=fixture(),full=patchFor(room,'b','all',['a','b','c']),following=patchFor(room,'b','following',['b','c']);
   for(const [id,patch] of [['c',full],['a',following]]){const changed=structuredClone(room);changed.schedules[id].revision++;await reset(changed);await assertFails(send(alice,patch));await verify(changed);}
  });
  await t.test('previously deleted members require a real fence, and operations cannot replay',async()=>{
   const room=fixture(),first=patchFor(room,'b','one',['b']),next=after(room,first),last=patchFor(next,'a','all',['a','c']);
   await reset(room);await assertSucceeds(commit(room,'b','one'));await verify(next);
   await assertFails(send(alice,first));await verify(next);
   await assertSucceeds(commit(next,'a','all'));await verify(after(next,last));
   const missing=structuredClone(room);delete missing.schedules.b;
   await reset(missing);await assertFails(send(alice,patchFor(missing,'a','all',['a','c'])));await verify(missing);
  });
  await t.test('ordinary deletion remains available; legacy series without a receipt and forged actor are denied',async()=>{
   const room=fixture();await reset(room);
   const ordinary={[rowPath('source')]:null,[edgePath('source')]:null,[fencePath('source')]:{scheduleRevision:4,deletedBy:'Alice',deletedAt:40}};
   await assertFails(send(alice,{...ordinary,[fencePath('source')]:{...ordinary[fencePath('source')],seriesDeleteId:'b'}}));await verify(room);
   const legacy={[rowPath('other')]:null,[fencePath('other')]:{scheduleRevision:1,deletedBy:'Alice',deletedAt:40}};
   await assertFails(send(alice,legacy));await verify(room);
   const full=patchFor(room,'b','all',['a','b','c']);await assertFails(send(alice,{...full,[opPath('b')]:{...full[opPath('b')],actorUid:'outside'}}));await verify(room);
   await assertSucceeds(send(alice,ordinary));await verify(after(room,ordinary));
  });
  await t.test('unauthorized, revoked, unverified, OAuth and signed-out callers cannot delete',async()=>{
   const room=fixture(),patch=patchFor(room,'b','all',['a','b','c']);await reset(room);
   for(const db of [who('viewer'),who('outside'),who('revoked'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()]){await assertFails(send(db,patch));await verify(room);}
  });
  await t.test('all 200 original occurrences are witnessed and deleted in one operation',async()=>{
   const items=Array.from({length:200},(_,i)=>item('target-'+i,new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10)));
   const room=fixture(items),ids=items.map(r=>r.id);await reset(room);
   const result=await assertSucceeds(commit(room,'target-0','all'));assert.deepEqual(result.deletedIds,ids);
   await verify(after(room,patchFor(room,'target-0','all',ids)));
  });
 }finally{await env.cleanup();}
});
