import test from 'node:test';
import assert from 'node:assert/strict';
import * as writer from '../board-schedule-series-delete-v1.mjs';
import {planFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const seriesId='native-batch-v1-a',base='rooms/room-a/';
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'task-a',revision:4};
function fixture(){
 const items=['a','b','c'].map((id,i)=>({...source,id,startAt:'2026-12-'+(14+i)+'T01:00:00.000Z',endAt:'2026-12-'+(14+i)+'T02:00:00.000Z',recurrenceSeriesId:seriesId,recurrenceDate:'2026-12-'+(14+i),revision:0,createdBy:'Alice',updatedBy:'Alice',createdAt:30,updatedAt:30}));
 const created=planFormalScheduleBatch({scope,source,sourceIsDraft:false,items});assert.equal(created.ok,true);
 const currentSchedules={source,other:{...items[0],id:'other',recurrenceSeriesId:'copy-other',revision:1},...Object.fromEntries(items.map((r,i)=>[r.id,{...r,revision:i+2}]))};
 const selection={kind:'schedule',collection:'schedules',selectedId:'b',memberIds:['a','b','c'],fingerprints:{a:{revision:2},b:{revision:3},c:{revision:4}}};
 const calls=[],db={};
 return {scope,roomId:'room-a',selection,deleteScope:'all',currentSchedules,receipt:created.patch[base+'scheduleBatchV1/'+seriesId],now:40,db,available:()=>true,firebaseModules:{ref:d=>{assert.equal(d,db);return db;},update:async(d,patch)=>{assert.equal(d,db);calls.push(patch);}},calls};
}
const run=f=>writer.commitFormalScheduleSeriesDelete(f);
for(const [deleteScope,ids] of [['one',['b']],['following',['b','c']],['all',['a','b','c']]])test('scope '+deleteScope+' deletes only its confirmed leaves and creates revision fences',async()=>{
 const f=fixture();f.deleteScope=deleteScope;const original=structuredClone(f.currentSchedules);const result=await run(f);const patch=f.calls[0],op=base+'scheduleSeriesDeleteV1/b';
 assert.equal(f.calls.length,1);assert.deepEqual(result.deletedIds,ids);assert.deepEqual(Object.keys(patch).sort(),[op,...ids.flatMap(id=>[base+'schedules/'+id,base+'scheduleDeletionV1/'+id,base+'taskRefsV1/task-a/schedules/'+id])].sort());
 for(const id of ids){assert.equal(patch[base+'schedules/'+id],null);assert.equal(patch[base+'taskRefsV1/task-a/schedules/'+id],null);assert.deepEqual(patch[base+'scheduleDeletionV1/'+id],{scheduleRevision:original[id].revision,deletedBy:'Alice',deletedAt:40,seriesDeleteId:'b'});}
 assert.deepEqual(patch[op],{seriesId,actorUid:'alice',mode:deleteScope,deletedAt:40,revisions:Object.fromEntries(Array.from({length:200},(_,i)=>['s'+i,[2,3,4][i]??0]))});
 assert.deepEqual(f.currentSchedules,original);assert.equal(result.committed,true);
});
test('already absent original members are witnessed without rewriting their fences',async()=>{
 const f=fixture();delete f.currentSchedules.a;f.selection.memberIds=['b','c'];delete f.selection.fingerprints.a;const result=await run(f);assert.deepEqual(result.deletedIds,['b','c']);assert.equal(f.calls[0][base+'scheduleSeriesDeleteV1/b'].revisions.s0,0);assert.equal(Object.hasOwn(f.calls[0],base+'scheduleDeletionV1/a'),false);
});
test('a missing receipt, legacy series, extra live member, changed revision or incomplete selection cannot write',async()=>{
 for(const change of [f=>f.receipt=null,f=>f.currentSchedules.b={...f.currentSchedules.b,recurrenceSeriesId:'copy-old'},f=>f.currentSchedules.d={...f.currentSchedules.c,id:'d'},f=>f.currentSchedules.c.revision++,f=>f.selection.memberIds=['b','c'],f=>delete f.currentSchedules.a,f=>f.receipt.slots.s2='b',f=>f.receipt.days['2026-12-16']='a',f=>f.scope={...scope,role:'viewer'},f=>f.roomId='room-b',f=>f.deleteScope='unknown']){
  const f=fixture();change(f);await assert.rejects(()=>run(f));assert.equal(f.calls.length,0);
 }
});
test('scope expiry and an ambiguous result never trigger a second write',async()=>{
 const f=fixture();let live=true;f.available=()=>live;f.firebaseModules.update=async(_db,p)=>{f.calls.push(p);live=false;};await assert.rejects(()=>run(f),/write-not-available/);assert.equal(f.calls.length,1);
 const g=fixture();g.firebaseModules.update=async(_db,p)=>{g.calls.push(p);throw Error('network');};await assert.rejects(()=>run(g),/network/);assert.equal(g.calls.length,1);
});
