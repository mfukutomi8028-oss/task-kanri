import test from 'node:test';
import assert from 'node:assert/strict';
import * as writer from '../board-schedule-delete-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const schedule={id:'s-1',title:'Meeting',startAt:'2026-12-12T01:00:00.000Z',endAt:'2026-12-12T02:00:00.000Z',assignee:'Alice',category:'General',location:'Office',memo:'Keep',relatedTaskId:'t-1',recurrenceSeriesId:'',recurrenceDate:'',createdAt:10,createdBy:'Bob',updatedAt:20,updatedBy:'Bob',revision:4,lastChange:{label:'Edit',summary:'Previous edit'}};
const schedulePath='rooms/room-a/schedules/s-1',fencePath='rooms/room-a/scheduleDeletionV1/s-1';
const fence={scheduleRevision:4,deletedBy:'Alice',deletedAt:30};
function fixture(extra={}){
  const db={},calls=[];let live=true,fail=false,retire=false;
  const args={scope,roomId:'room-a',id:'s-1',expectedRevision:4,currentSchedule:structuredClone(schedule),now:30,...extra};
  const save=async()=>writer.commitFormalScheduleDelete({...args,db,available:()=>live,firebaseModules:{ref(database){assert.equal(database,db);return 'root';},async update(target,patch){calls.push({target,patch:structuredClone(patch)});if(fail)throw Error('network');if(retire)live=false;}}});
  return {args,calls,save,close:()=>{live=false;},fail:()=>{fail=true;},retire:()=>{retire=true;}};
}
test('single schedule deletion writes only its null and immutable revision fence in one update',async()=>{
  const f=fixture();assert.deepEqual(await f.save(),{committed:true,affectedPaths:[schedulePath,fencePath,'rooms/room-a/taskRefsV1/t-1/schedules/s-1']});
  assert.deepEqual(f.calls,[{target:'root',patch:{[schedulePath]:null,[fencePath]:fence,'rooms/room-a/taskRefsV1/t-1/schedules/s-1':null}}]);assert.deepEqual(f.args.currentSchedule,schedule);
});
test('unlinked and legacy absent series fields permit the same narrow deletion',async()=>{
  const raw={...schedule,relatedTaskId:''};delete raw.recurrenceSeriesId;delete raw.recurrenceDate;
  const f=fixture({currentSchedule:raw});await f.save();assert.deepEqual(f.calls[0].patch,{[schedulePath]:null,[fencePath]:fence});
});
test('changed or missing record, unsafe IDs and invalid revisions fail before any write',async()=>{
  for(const extra of [{currentSchedule:null},{currentSchedule:{...schedule,id:'other'}},{currentSchedule:{...schedule,revision:5}},{expectedRevision:3},{expectedRevision:'4'},{expectedRevision:0,currentSchedule:{...schedule,revision:0}},{id:'bad/key',currentSchedule:{...schedule,id:'bad/key'}},{id:'constructor',currentSchedule:{...schedule,id:'constructor'}}]){
    const f=fixture(extra);await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);
  }
});
test('series members and malformed recurrence metadata are not single schedule deletions',async()=>{
  for(const patch of [{recurrenceSeriesId:'series-a'},{recurrenceDate:'2026-12-12'},{recurrenceSeriesId:null},{recurrenceSeriesId:0},{recurrenceDate:0}]){
    const f=fixture({currentSchedule:{...schedule,...patch}});await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);
  }
});
test('unapproved scope, wrong room and invalid timestamp reject the command',async()=>{
  for(const extra of [{scope:{...scope,role:'viewer'}},{scope:{...scope,status:'retired'}},{roomId:'room-b'},{scope:{...scope,displayName:''}},{now:0},{now:1.5}]){
    const f=fixture(extra);await assert.rejects(f.save(),/permission-denied|invalid-input/);assert.deepEqual(f.calls,[]);
  }
});
test('unavailable scope or ambiguous acknowledgement never triggers another write',async()=>{
  const f=fixture();f.close();await assert.rejects(f.save(),/write-not-available/);assert.deepEqual(f.calls,[]);
  const g=fixture();g.fail();await assert.rejects(g.save(),/network/);assert.equal(g.calls.length,1);
  const h=fixture();h.retire();await assert.rejects(h.save(),/write-not-available/);assert.equal(h.calls.length,1);
});
