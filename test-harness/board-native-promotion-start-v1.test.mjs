import test from 'node:test';
import assert from 'node:assert/strict';
import {planScopedTodoPromotion} from '../todo-sync-v136.js';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const source={id:'todo-a',owner:'Alice',text:'Private title',memo:'Private memo',completed:false,completedAt:0,order:3,revision:4,createdAt:10,updatedAt:20};
const context={todoId:'todo-a',owner:'Alice',baseRevision:4,taskId:'task-new'};
const task={id:'task-new',title:'Shared title',description:'Shared description',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'2026-12-20',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:0,createdAt:30,updatedAt:30,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const room='rooms/room-a/',own='boardPrivateV1/room-a/alice/';
const taskPath=room+'tasks/task-new',todoPath=own+'todos/todo-a',receiptPath=own+'todoPromotions/todo-a/4',startPath=room+'taskStarts/task-new';
const start={date:'2026-12-16',revision:1,updatedBy:'Alice',updatedAt:30};
const receipt={taskId:'task-new',sourceRevision:4,completedRevision:5,committedAt:30};
const completed={...source,ownerUid:'alice',completed:true,completedAt:30,updatedAt:30,revision:5};
const args=extra=>({scope,roomId:'room-a',source,context,task,existingTask:null,now:30,startIntent:{date:start.date,revision:0},currentStart:null,...extra});
const plan=extra=>planScopedTodoPromotion(args(extra));

test('start date and immutable receipt are included in the same exact four-leaf promotion',()=>{
 assert.deepEqual(plan(),{patch:{[taskPath]:{...task,revision:1},[todoPath]:completed,[receiptPath]:{...receipt,startDate:start.date},[startPath]:start},affectedPaths:[taskPath,todoPath,receiptPath,startPath]});
 assert.equal(task.revision,0);assert.equal(source.completed,false);
});
test('explicit blank date creates no start record but is bound to the receipt',()=>{
 assert.deepEqual(plan({startIntent:{date:'',revision:0}}),{patch:{[taskPath]:{...task,revision:1},[todoPath]:completed,[receiptPath]:{...receipt,startDate:''}},affectedPaths:[taskPath,todoPath,receiptPath]});
});
test('legacy planner call retains the original three-leaf shape',()=>{
 assert.deepEqual(plan({startIntent:undefined,currentStart:undefined}),{patch:{[taskPath]:{...task,revision:1},[todoPath]:completed,[receiptPath]:receipt},affectedPaths:[taskPath,todoPath,receiptPath]});
});
test('invalid dates, invalid deadline and start after deadline are rejected',()=>{
 for(const date of ['2026-02-30','2026-12-21','2026-2-03',null,undefined])assert.throws(()=>plan({startIntent:{date,revision:0}}),/invalid-input/);
 assert.throws(()=>plan({task:{...task,dueDate:'2026-13-01'}}),/invalid-input/);
 const result=plan({task:{...task,dueDate:''}});assert.deepEqual(result.patch[startPath],start);
});
test('start base must prove absence and exact initial revision, even with blank input',()=>{
 for(const extra of [{currentStart:start},{currentStart:undefined},{startIntent:null},{startIntent:{date:'',revision:1}},{startIntent:{date:'',revision:'0'}},{currentStart:start,startIntent:{date:'',revision:0}},{startIntent:undefined}])assert.throws(()=>plan(extra),/conflict/);
});
test('failed source, target collision and unauthorized account cannot produce any patch',()=>{
 for(const extra of [{source:{...source,revision:5}},{existingTask:{...task,revision:1}},{task:{...task,id:'bad id'},context:{...context,taskId:'bad id'}},{scope:{...scope,role:'viewer'}},{task:{...task,recurringParentId:'parent'}}])assert.throws(()=>plan(extra),/conflict|permission-denied/);
});
test('start intent is detached and private receipt does not leak source details to shared records',()=>{
 const intent={date:start.date,revision:0};const result=plan({startIntent:intent});intent.date='2026-12-19';assert.equal(result.patch[receiptPath].startDate,start.date);assert.deepEqual(result.patch[startPath],start);
 const shared=JSON.stringify([result.patch[taskPath],result.patch[startPath]]);for(const value of [source.text,source.memo,source.id,scope.uid])assert.ok(!shared.includes(value));
});
