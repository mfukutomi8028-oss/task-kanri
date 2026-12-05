import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomRecurringTaskCreationV1,planRoomRecurringTaskStatusV1,planStagedTaskLifecycle} from '../security/staged-task-lifecycle.mjs';
const trusted={uid:'alice',roomId:'room-a',now:Date.parse('2026-12-05T12:00:00Z')};
const fixture=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice'],categories:['IT']}},shared:{taskStarts:{other:{date:'2027-01-01'}},schedules:{keep:{title:'Keep'}}}});
const create={kind:'create',requestId:'create-a',values:{title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:'未着手',priority:'中',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{text:'Check',done:true}],pinned:true,recurrence:'none'},repeat:{method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:2,endDate:'',selectedDates:[]}}};
const command=(taskKey,expectedRevision,requestId,status='完了',completedMemo='Done')=>({kind:'recurring-status',taskKey,expectedRevision,requestId,status,completedMemo});
function setup(){const result=planRoomRecurringTaskCreationV1(fixture(),create,trusted);assert.equal(result.action,'commit');return result;}
test('root receipt and complete/child/receipt commit are atomic and replay returns historical successor',()=>{
  const first=setup(),id=first.taskKey,cmd=command(id,1,'finish-a'),before=structuredClone(first.room);
  assert.equal(first.room.operations.taskLifecycleWrites.alice['create-a'].kind,'create-recurring');
  const result=planRoomRecurringTaskStatusV1(first.room,cmd,trusted);
  assert.equal(result.action,'commit');assert.equal(result.revision,2);
  assert.equal(result.successorId,'rec-'+id+'-2027-01-25');assert.equal(result.successorDate,'2027-01-25');
  const parent=result.room.shared.tasks[id],child=result.room.shared.tasks[result.successorId];
  assert.equal(parent.status,'完了');assert.equal(parent.completedMemo,'Done');assert.equal(parent.nextRecurringTaskId,child.id);assert.equal(child.checklist[0].done,false);assert.equal(child.dueDate,'2027-01-27');
  assert.deepEqual(result.room.shared.taskStarts,before.shared.taskStarts);assert.deepEqual(result.room.shared.schedules,before.shared.schedules);assert.deepEqual(first.room,before);
  assert.deepEqual(planRoomRecurringTaskStatusV1(result.room,cmd,{...trusted,now:trusted.now+86400000}),{action:'replayed',taskKey:id,revision:2,successorId:child.id,successorDate:'2027-01-25'});
  assert.equal(planRoomRecurringTaskStatusV1(result.room,{...cmd,completedMemo:'Different'},trusted).action,'deny');
  assert.equal(planRoomRecurringTaskCreationV1(result.room,create,trusted).action,'replayed');
});
test('reopen and recomplete preserve previous successor; another completion of the child advances the chain',()=>{
  const first=setup(),id=first.taskKey,cmd=command(id,1,'finish-a'),done=planRoomRecurringTaskStatusV1(first.room,cmd,trusted);
  assert.equal(done.action,'commit');
  const open=planRoomRecurringTaskStatusV1(done.room,command(id,2,'open-a','未着手',''),trusted);
  assert.equal(open.action,'commit');assert.equal(open.successorId,'');
  const redone=planRoomRecurringTaskStatusV1(open.room,command(id,3,'finish-again'),trusted);
  assert.equal(redone.action,'commit');assert.equal(redone.successorId,'');assert.equal(Object.keys(redone.room.shared.tasks).length,2);
  assert.equal(planRoomRecurringTaskStatusV1(redone.room,cmd,trusted).successorId,done.successorId);
  const child=planRoomRecurringTaskStatusV1(redone.room,command(done.successorId,1,'finish-b'),{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  assert.equal(child.action,'commit');assert.equal(child.successorDate,'2027-02-25');
  const tail=planRoomRecurringTaskStatusV1(child.room,command(child.successorId,1,'finish-c'),{...trusted,now:Date.parse('2027-02-26T12:00:00Z')});
  assert.equal(tail.action,'commit');assert.equal(tail.successorId,'');assert.equal(Object.keys(tail.room.shared.tasks).length,3);
});
test('ordinary routes remain closed; viewer, stale revision, cross-room and occupied child cannot write',()=>{
  const first=setup(),id=first.taskKey,cmd=command(id,1,'finish-a');
  for(const actor of [{...trusted,uid:'bob'},{...trusted,roomId:'elsewhere'}])assert.equal(planRoomRecurringTaskStatusV1(first.room,cmd,actor).action,'deny');
  assert.equal(planRoomRecurringTaskStatusV1(first.room,{...cmd,expectedRevision:2},trusted).action,'deny');
  assert.equal(planStagedTaskLifecycle(first.room,{...cmd,kind:'status'},trusted).action,'deny');
  const suspended=structuredClone(first.room);suspended.internal.identities.alice.suspendedAt=1;assert.equal(planRoomRecurringTaskStatusV1(suspended,cmd,trusted).action,'deny');
  const occupied=structuredClone(first.room);occupied.shared.tasks['rec-'+id+'-2027-01-25']={title:'Existing'};
  assert.equal(planRoomRecurringTaskStatusV1(occupied,cmd,trusted).action,'deny');
});
