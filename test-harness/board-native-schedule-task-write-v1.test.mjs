// Run against the entire canonical persistence adapter; simulate only the SDK boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={};
runInNewContext(readFileSync(new URL('../workspace-start-date-v548.js',import.meta.url),'utf8'),{window});
const writer=window.WorkBoardStartDatePersistenceV548.commitFormalTaskStart;
const plain=value=>JSON.parse(JSON.stringify(value));
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const db={},room='rooms/room-a/',taskPath=room+'tasks/task-new',schedulePath=room+'schedules/schedule-a',startPath=room+'taskStarts/task-new';
const task={id:'task-new',title:'Prepare',description:'',assignee:'Alice',status:'Open',priority:'high',category:'IT',requester:'',dueDate:'2026-12-20',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:200,updatedAt:200,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const schedule={id:'schedule-a',title:'Meeting',startAt:'2026-12-20T00:00:00.000Z',endAt:'2026-12-20T01:00:00.000Z',assignee:'Bob',category:'IT',location:'Office',memo:'Preserve me',relatedTaskId:'',recurrenceSeriesId:'series-a',recurrenceDate:'2026-12-20',createdAt:10,createdBy:'Bob',updatedAt:30,updatedBy:'Bob',revision:4,lastChange:{label:'Edit',summary:'Previous edit'}};
const linked={...schedule,relatedTaskId:'task-new',updatedBy:'Alice',updatedAt:200,revision:5};
function fixture(extra={}){
 const calls=[];let live=true,fail=false,retire=false;
 const args={scope,roomId:'room-a',currentTask:null,currentStart:null,nextTask:plain(task),create:true,date:'2026-12-16',expectedStartRevision:0,now:200,scheduleLink:{currentSchedule:plain(schedule),expectedRevision:4},...extra};
 const save=()=>writer({...args,db,available:()=>live,firebaseModules:{ref(database){assert.equal(database,db);return 'root';},async update(target,patch){calls.push({target,patch:plain(patch)});if(fail)throw Error('network');if(retire)live=false;}}});
 return {calls,save,close:()=>{live=false;},fail:()=>{fail=true;},retire:()=>{retire=true;}};
}
test('new task, schedule link and explicit start are one exact atomic update',async()=>{
 const f=fixture();assert.deepEqual(plain(await f.save()),{committed:true,affectedPaths:[taskPath,startPath,schedulePath,'rooms/room-a/taskRefsV1/task-new/schedules/schedule-a']});assert.deepEqual(f.calls,[{target:'root',patch:{[taskPath]:task,[startPath]:{date:'2026-12-16',revision:1,updatedBy:'Alice',updatedAt:200},[schedulePath]:linked,'rooms/room-a/taskRefsV1/task-new/schedules/schedule-a':true}}]);
});
test('blank start links task and schedule without materializing a date',async()=>{
 const f=fixture({date:''});assert.deepEqual(plain(await f.save()),{committed:true,affectedPaths:[taskPath,schedulePath,'rooms/room-a/taskRefsV1/task-new/schedules/schedule-a']});assert.deepEqual(f.calls,[{target:'root',patch:{[taskPath]:task,[schedulePath]:linked,'rooms/room-a/taskRefsV1/task-new/schedules/schedule-a':true}}]);
});
test('stale, already linked, malformed or absent source is rejected before any write',async()=>{
 for(const scheduleLink of [{currentSchedule:schedule,expectedRevision:3},{currentSchedule:{...schedule,relatedTaskId:'existing'},expectedRevision:4},{currentSchedule:{...schedule,revision:0},expectedRevision:0},{currentSchedule:{...schedule,id:'bad/key'},expectedRevision:4},{currentSchedule:{...schedule,endAt:schedule.startAt},expectedRevision:4},{currentSchedule:null,expectedRevision:4},null]){
  const f=fixture({scheduleLink});await assert.rejects(f.save(),/revision-or-relation-mismatch|invalid-input/);assert.deepEqual(f.calls,[]);
 }
});
test('link creation cannot overwrite an existing task or orphan start',async()=>{
 const existing={...task,revision:1};
 for(const opts of [{create:false,currentTask:existing,nextTask:{...existing,revision:2}},{currentTask:existing},{currentStart:{date:'2026-12-15',revision:1},expectedStartRevision:1}]){
  const f=fixture(opts);await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);
 }
});
test('invalid or reversed start date and insufficient role cannot link a schedule',async()=>{
 for(const opts of [{date:'2026-02-30'},{date:'2026-12-21'},{scope:{...scope,role:'viewer'}}]){const f=fixture(opts);await assert.rejects(f.save(),/invalid-input|permission-denied/);assert.deepEqual(f.calls,[]);}
});
test('closed gate and ambiguous network outcome never fall back or send a second update',async()=>{
 const f=fixture();f.close();await assert.rejects(f.save(),/write-not-available/);assert.deepEqual(f.calls,[]);
 const g=fixture();g.fail();await assert.rejects(g.save(),/network/);assert.equal(g.calls.length,1);assert.deepEqual(g.calls[0].patch[schedulePath],linked);
 const h=fixture();h.retire();await assert.rejects(h.save(),/write-not-available/);assert.equal(h.calls.length,1);
});
