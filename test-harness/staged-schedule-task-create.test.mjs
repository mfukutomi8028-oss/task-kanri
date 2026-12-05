import test from 'node:test';
import assert from 'node:assert/strict';
import {planStagedTaskLifecycle as task,validStagedTaskLifecycleIntent as valid} from '../security/staged-task-lifecycle.mjs';
import {planStagedScheduleWrite as schedule} from '../security/staged-schedule-write.mjs';
const actor={uid:'alice',roomId:'room-a',now:1796263200000};
const taskId='formalTask_019ee9d48e718845dab9b16c0b35bf1d9c1fa8343320a384858db9edfd065321';
const scheduleId='formalSchedule_55ffb3afcaf14392a3baaaf25219cff1565616ee41f76df8e6ac47bb8ba0e62f';
const childId='taskLink_019ee9d48e718845dab9b16c0b35bf1d9c1fa8343320a384858db9edfd065321';
const scheduleValues={title:'Meeting',startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',location:'Room',memo:'Keep original memo'};
const values={title:' Preparation ',description:' Details ',assignee:'Bob',category:'Meeting',status:'対応中',priority:'高',dueDate:'2026-12-04',dueTime:'23:30',requester:' Ward ',tags:['予定関連','設備'],checklist:[{text:'Prepare',done:false},{text:'Confirm',done:true}],pinned:true,recurrence:'none'};
const command={kind:'create-from-schedule',requestId:'fromSchedule1',scheduleId,expectedScheduleRevision:4,values};
const source=()=>{
 const base={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice','Bob'],categories:['Meeting','その他']}},shared:{tasks:{peer:{title:'Peer',revision:2}},schedules:{},knowledge:{k:{title:'Keep'}},taskStarts:{peer:{date:'2026-12-03'}}},personal:{bob:{todos:{p:{text:'Private'}}}},operations:{other:{keep:true}}};
 const made=schedule(base,{kind:'create',requestId:'source1',...scheduleValues,assignment:{assignee:'Bob',category:'Meeting'}},actor);assert.equal(made.action,'commit');assert.equal(made.scheduleId,scheduleId);
 made.room.shared.schedules[scheduleId].revision=4;return made.room;
};
function run(room,intent=command,who=actor,planner=task){const before=structuredClone(room),input=structuredClone(intent);const result=planner(room,intent,who);assert.deepEqual(room,before);assert.deepEqual(intent,input);return result;}
function commit(room,intent=command,planner=task){const result=run(room,intent,actor,planner);assert.equal(result.action,'commit',result.reason);return result;}
const deny=(room,intent=command,who=actor,planner=task)=>assert.equal(run(room,intent,who,planner).action,'deny');
const update={kind:'update',requestId:'unlink1',scheduleId,expectedRevision:5,...scheduleValues,relation:{taskId:'',expectedTaskRevision:null}};
const deleteTask={kind:'delete',requestId:'deleteTask1',taskKey:taskId,expectedRevision:1};
const deleteSchedule={kind:'delete',requestId:'deleteSchedule1',scheduleId,expectedRevision:6};
test('composite creates full task and links schedule as one immutable candidate',()=>{
 const room=source();assert.equal(valid(command),true);const result=commit(room);assert.equal(result.taskKey,taskId);assert.equal(result.revision,1);assert.equal(result.scheduleId,scheduleId);assert.equal(result.scheduleRevision,5);
 const saved=result.room.shared.tasks[taskId],linked=result.room.shared.schedules[scheduleId];
 assert.deepEqual(saved,{id:taskId,title:'Preparation',description:'Details',assignee:'Bob',category:'Meeting',status:'対応中',priority:'高',dueDate:'2026-12-04',dueTime:'23:30',requester:'Ward',tags:['予定関連','設備'],checklist:[{id:'taskChecklist_d3c32eca7c97e0ef55281cd37c21958435aa30c30d748512053c6e301ef228e2',text:'Prepare',done:false},{id:'taskChecklist_b6dc3d1fe44bbe9a96bfdca3def73b66505f15e04a3bc2913b22ff07d1242e75',text:'Confirm',done:true}],pinned:true,recurrence:'none',revision:1,createdBy:'Alice',createdAt:actor.now,updatedBy:'Alice',updatedAt:actor.now,completedAt:0,completedMemo:'',history:[{id:'taskAction_'+taskId.slice('formalTask_'.length),author:'Alice',text:'タスクを作成しました。',createdAt:actor.now}]});
 assert.equal(linked.relatedTaskId,taskId);assert.equal(linked.revision,5);for(const k of Object.keys(room.shared.schedules[scheduleId]).filter(k=>!['relatedTaskId','revision','updatedAt','updatedBy','lastChange'].includes(k)))assert.deepEqual(linked[k],room.shared.schedules[scheduleId][k]);
 assert.deepEqual(result.room.shared.tasks.peer,room.shared.tasks.peer);for(const k of ['knowledge','taskStarts'])assert.deepEqual(result.room.shared[k],room.shared[k]);for(const k of ['access','internal','personal'])assert.deepEqual(result.room[k],room[k]);assert.deepEqual(result.room.operations.other,room.operations.other);
 const marker=result.room.operations.taskLifecycleWrites.alice.fromSchedule1,child=result.room.operations.scheduleWrites.alice[childId];assert.equal(marker.scheduleRevision,5);assert.equal(marker.scheduleReceiptDigest,child.digest);assert.equal(Object.hasOwn(marker,'scheduleId'),false);assert.equal(child.scheduleId,scheduleId);assert.equal(child.revision,5);assert.deepEqual(commit(room).room,result.room);
});
test('stale, missing, linked, recurring, unknown or lossy source never creates a stray task',()=>{
 for(const mutate of [r=>delete r.shared.schedules[scheduleId],r=>r.shared.schedules[scheduleId].revision++,r=>r.shared.schedules[scheduleId].relatedTaskId='peer',r=>r.shared.schedules[scheduleId].recurrenceSeriesId='series',r=>r.shared.schedules[scheduleId].recurrenceDate='2026-12-04',r=>r.shared.schedules[scheduleId].extension=true,r=>r.shared.schedules[scheduleId].memo=' Keep original memo ',r=>r.shared.schedules[scheduleId].id='other']){const room=source();mutate(room);deny(room);assert.equal(Object.hasOwn(room.shared.tasks,taskId),false);}
});
test('invalid composite fields are rejected rather than discarded',()=>{
 const sparse=Array(1);for(const patch of [{title:' '},{description:'x'.repeat(2001)},{assignee:' Bob '},{category:''},{status:'完了'},{status:'custom'},{priority:'urgent'},{dueDate:'2026-02-30'},{dueDate:'2026-04-31'},{dueDate:'',dueTime:'09:00'},{dueTime:'24:00'},{dueTime:'9:00'},{requester:'x'.repeat(121)},{tags:Array(21).fill('x')},{tags:sparse},{tags:[' ']},{checklist:Array(41).fill({text:'x',done:false})},{checklist:[{text:'',done:false}]},{checklist:[{id:'forged',text:'x',done:false}]},{checklist:[{text:'x',done:1}]},{pinned:1},{recurrence:'weekly'},{extra:true}]){const intent={...command,values:{...values,...patch}};assert.equal(valid(intent),false,JSON.stringify(patch).slice(0,100));deny(source(),intent);}
 for(const intent of [{...command,uid:'alice'},{...command,roomId:'other'},{...command,taskKey:taskId},{...command,scheduleId:'../bad'},{...command,expectedScheduleRevision:Number.MAX_SAFE_INTEGER},{...command,requestId:'__proto__'},{...command,values:null}]){assert.equal(valid(intent),false);deny(source(),intent);}
});
test('current approved editor and configured task assignment are mandatory',()=>{
 for(const who of [{...actor,uid:'bob'},{...actor,uid:'unknown'}])deny(source(),command,who);
 for(const mutate of [r=>r.internal.identities.alice.approved=false,r=>r.internal.identities.alice.suspendedAt=0,r=>r.internal.meta.users=['Alice'],r=>r.internal.meta.categories=['その他'],r=>r.internal.meta.users=['Alice','Bob','Ｂｏｂ']]){const room=source();mutate(room);deny(room);}
});
test('colliding IDs, corrupt ledgers and oversized maps do not create a partial task',()=>{
 for(const mutate of [r=>r.shared.tasks[taskId]={title:'Existing'},r=>r.operations.taskLifecycleTombstones={[taskId]:2},r=>r.operations.scheduleWrites.alice[childId]={kind:'update'},r=>r.operations.scheduleWrites.alice=[],r=>r.operations.scheduleTombstones={[scheduleId]:7},r=>r.shared.tasks=Object.fromEntries(Array.from({length:500},(_,i)=>['peer'+i,{title:'Task',revision:1}])),r=>{for(let i=0;i<500;i++)r.shared.schedules['peer'+i]={title:'Schedule'};}]){const room=source();mutate(room);deny(room);}
});
test('historical paired receipt survives later changes without recreating either record',()=>{
 const first=commit(source()),replay={action:'replayed',taskKey:taskId,revision:1,scheduleId,scheduleRevision:5};assert.deepEqual(run(first.room),replay);
 const changed=commit(first.room,{kind:'status',requestId:'status1',taskKey:taskId,expectedRevision:1,status:'保留',completedMemo:''}).room;
 const unlinked=commit(changed,update,schedule).room;assert.deepEqual(run(unlinked),replay);
 const removedTask=commit(unlinked,{...deleteTask,expectedRevision:2}).room;const removedBoth=commit(removedTask,deleteSchedule,schedule).room;
 assert.equal(Object.hasOwn(removedBoth.shared.tasks,taskId),false);assert.equal(Object.hasOwn(removedBoth.shared.schedules,scheduleId),false);assert.deepEqual(run(removedBoth),replay);
 assert.equal(removedBoth.operations.taskLifecycleTombstones[taskId],3);assert.equal(removedBoth.operations.scheduleTombstones[scheduleId],7);
});
test('exact paired receipts fail closed on inconsistency or different intent',()=>{
 const r=commit(source()).room;deny(r,{...command,values:{...values,title:'Different'}});deny(r,{...command,expectedScheduleRevision:5});deny(r,{...command,scheduleId:'other'});deny(r,{...command,kind:'create',values:undefined});
 for(const mutate of [s=>delete s.operations.taskLifecycleWrites.alice.fromSchedule1,s=>s.operations.taskLifecycleWrites.alice.fromSchedule1.scheduleReceiptDigest='0'.repeat(64),s=>s.operations.taskLifecycleWrites.alice.fromSchedule1.scheduleRevision=6,s=>delete s.operations.scheduleWrites.alice[childId],s=>s.operations.scheduleWrites.alice[childId].digest='0'.repeat(64),s=>s.operations.scheduleWrites.alice[childId].scheduleId='other',s=>s.operations.scheduleWrites.alice[childId].authorUid='bob',s=>delete s.shared.tasks[taskId],s=>delete s.shared.schedules[scheduleId],s=>s.internal.identities.alice.approved=false]){const state=structuredClone(r);mutate(state);deny(state);}
});
test('linked deletion remains blocked; only an explicit saved unlink permits later deletion',()=>{
 const r=commit(source()).room;deny(r,deleteTask);deny(r,{...deleteSchedule,expectedRevision:5},actor,schedule);
 const unlinked=commit(r,update,schedule).room;
 const corrupt=structuredClone(unlinked);delete corrupt.operations.scheduleWrites.alice[childId];deny(corrupt,deleteTask);
 const removed=commit(unlinked,deleteTask).room;assert.equal(removed.operations.taskLifecycleTombstones[taskId],2);
 assert.equal(commit(removed,deleteSchedule,schedule).room.operations.scheduleTombstones[scheduleId],7);
});
test('empty optional lists persist as empty collections and do not require a due date',()=>{
 const result=commit(source(),{...command,values:{...values,tags:[],checklist:[],dueDate:'',dueTime:'',requester:''}});const saved=result.room.shared.tasks[taskId];assert.deepEqual(saved.tags,[]);assert.deepEqual(saved.checklist,[]);assert.equal(saved.dueDate,'');assert.equal(saved.dueTime,'');
});
test('legacy create receipt stays byte-compatible',()=>{
 const intent={kind:'create',requestId:'createA',title:' New task ',description:' Details '};const made=commit(source(),intent);assert.equal(made.taskKey,'formalTask_88def49031532ddc16c5a3f23d606815cb3a4dbddf0f3a3de85798c911a920fc');assert.equal(made.room.operations.taskLifecycleWrites.alice.createA.digest,'d60f270a406256a01268833896373be46509658d18ed750c303b4aabddc77070');assert.deepEqual(run(made.room,intent),{action:'replayed',taskKey:made.taskKey,revision:1});
});
