import test from 'node:test';
import assert from 'node:assert/strict';
import * as batch from '../board-schedule-batch-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const source={id:'source',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'',revision:4};
const item=(id,date)=>({...source,id,startAt:date+'T01:00:00.000Z',endAt:date+'T02:00:00.000Z',recurrenceSeriesId:'native-batch-v1-a',recurrenceDate:date,revision:0,createdAt:30,updatedAt:30,createdBy:'Alice',updatedBy:'Alice'});
function fixture(){
 const items=[item('a','2026-12-14'),item('b','2026-12-15')],db={},calls=[];
 const firebaseModules={ref:(database,path)=>{assert.equal(database,db);assert.equal(path,undefined);return db;},update:async(target,patch)=>{assert.equal(target,db);calls.push(patch);}};
 return {scope,roomId:'room-a',source,sourceIsDraft:false,items,db,available:()=>true,firebaseModules,calls};
}
const call=f=>batch.commitFormalScheduleBatch(f);
const path='rooms/room-a/';

test('one acknowledged root update writes only the two intended leaves and their receipt',async()=>{
 const f=fixture(),before=structuredClone(f.items),result=await call(f);
 assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0],{
  [path+'schedules/a']:{...before[0],revision:1},[path+'schedules/b']:{...before[1],revision:1},
  [path+'scheduleBatchV1/native-batch-v1-a']:{actorUid:'alice',sourceId:'source',sourceRevision:4,seriesId:'native-batch-v1-a',firstId:'a',secondId:'b',items:{a:{slot:'s0',date:'2026-12-14'},b:{slot:'s1',date:'2026-12-15'}},slots:{s0:'a',s1:'b'},days:{'2026-12-14':'a','2026-12-15':'b'}}
 });
 assert.deepEqual(result,{committed:true,createdIds:['a','b'],affectedPaths:[path+'schedules/a',path+'schedules/b',path+'scheduleBatchV1/native-batch-v1-a']});
 assert.deepEqual(f.items,before);
});
test('wrong room, invalid input and viewer cannot invoke a database update',async()=>{
 for(const override of [{roomId:'room-b'},{scope:{...scope,role:'viewer'}},{items:[]},{db:null}]){
  const f=Object.assign(fixture(),override);await assert.rejects(()=>call(f));assert.equal(f.calls.length,0);
 }
});
test('scope expiration before dispatch prevents all writes',async()=>{
 const f=fixture();let checks=0;f.available=()=>++checks===1;
 await assert.rejects(()=>call(f),/write-not-available/);assert.equal(f.calls.length,0);
});
test('the writer waits for acknowledgement and never claims success after a scope change',async()=>{
 const f=fixture();let resolveAck;let active=true;let settled=false;
 f.available=()=>active;f.firebaseModules.update=(_target,patch)=>{f.calls.push(patch);return new Promise(resolve=>{resolveAck=resolve;});};
 const pending=call(f).finally(()=>{settled=true;});
 await Promise.resolve();assert.equal(f.calls.length,1);assert.equal(settled,false);
 active=false;resolveAck();await assert.rejects(pending,/write-not-available/);assert.equal(f.calls.length,1);
});
test('server denial is propagated without retry or local success',async()=>{
 const f=fixture();const failure=Object.assign(new Error('permission denied'),{code:'PERMISSION_DENIED'});
 f.firebaseModules.update=async(_target,patch)=>{f.calls.push(patch);throw failure;};
 await assert.rejects(()=>call(f),error=>error===failure);assert.equal(f.calls.length,1);
});
