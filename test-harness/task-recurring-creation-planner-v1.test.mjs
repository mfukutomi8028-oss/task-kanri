import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomRecurringTaskCreationV1,planRoomDetailedTaskCreationV1,planStagedTaskLifecycle,stagedTaskCreateKey} from '../security/staged-task-lifecycle.mjs';
const trusted={uid:'alice',roomId:'room-a',now:Date.parse('2026-12-05T12:00:00Z')};
const fixture=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}},meta:{users:['Alice','Carol'],categories:['IT']}},shared:{schedules:{keep:{title:'Keep unchanged'}}}});
const values={title:' Inspection ',description:'Body',assignee:'Carol',category:'IT',status:'未着手',priority:'高',dueDate:'',dueTime:'',requester:'Bob',tags:[' network '],checklist:[{text:'Check',done:false}],pinned:true,recurrence:'none'};
const repeat={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}};
const intent={kind:'create',requestId:'recurring-a',values,repeat};
test('separate trusted recurring creation preserves unrelated data and assigns canonical series identity',()=>{
  const room=fixture(),before=structuredClone(room),result=planRoomRecurringTaskCreationV1(room,intent,trusted);
  assert.equal(result.action,'commit');
  const id=stagedTaskCreateKey('alice','recurring-a'),row=result.room.shared.tasks[id];
  assert.equal(result.taskKey,id);assert.equal(result.revision,1);
  assert.equal(row.title,'Inspection');assert.equal(row.createdBy,'Alice');assert.equal(row.recurrence,'monthlyDay');
  assert.equal(row.recurrenceRule.seriesId,id);assert.equal(row.recurrenceRule.generatedCount,0);
  assert.equal(row.recurrenceRule.occurrenceDate,'');assert.equal(row.recurringParentId,'');assert.equal(row.nextRecurringTaskId,'');
  assert.equal(Object.hasOwn(row.recurrenceRule,'selectedDates'),false);
  assert.deepEqual(result.room.shared.schedules,before.shared.schedules);assert.deepEqual(room,before);
  assert.equal(planRoomRecurringTaskCreationV1(result.room,intent,{...trusted,now:Date.parse('2030-01-01T12:00:00Z')}).action,'replayed');
  const corrupt=structuredClone(result.room);corrupt.shared.tasks[id].recurrenceRule.generatedCount=1;
  assert.equal(planRoomRecurringTaskCreationV1(corrupt,intent,trusted).action,'deny');
  assert.equal(planRoomRecurringTaskCreationV1(result.room,{...intent,repeat:{...repeat,rule:{...repeat.rule,count:8}}},trusted).action,'deny');
  assert.equal(planRoomRecurringTaskCreationV1(result.room,intent,{...trusted,roomId:'room-b'}).action,'deny');
});
test('ordinary planners reject the separate command and recurring planner cannot create an ordinary task',()=>{
  const {repeat:unused,...ordinary}=intent;
  assert.equal(planRoomDetailedTaskCreationV1(fixture(),intent,trusted).action,'deny');
  assert.equal(planStagedTaskLifecycle(fixture(),intent,trusted).action,'deny');
  assert.equal(planRoomRecurringTaskCreationV1(fixture(),ordinary,trusted).action,'deny');
  const result=planRoomDetailedTaskCreationV1(fixture(),ordinary,trusted);assert.equal(result.action,'commit');
  assert.equal(planRoomRecurringTaskCreationV1(result.room,intent,trusted).action,'deny');
});
test('invalid actors, unknown assignments, impossible rule and incoming links fail closed',()=>{
  const id=stagedTaskCreateKey('alice','recurring-a');
  for(const change of [r=>r.access.members.alice='viewer',r=>r.internal.identities.alice.approved=false,r=>delete r.internal.meta,r=>r.shared.tasks=Object.fromEntries(Array.from({length:500},(_,i)=>['task'+i,{}])),r=>r.shared.tasks={existing:{recurringParentId:id}}]){
    const room=fixture();change(room);assert.equal(planRoomRecurringTaskCreationV1(room,intent,trusted).action,'deny');
  }
  assert.equal(planRoomRecurringTaskCreationV1(fixture(),{...intent,values:{...values,assignee:'Unknown'}},trusted).action,'deny');
  assert.equal(planRoomRecurringTaskCreationV1(fixture(),{...intent,repeat:{method:'dates',rule:{...repeat.rule,endMode:'dates',selectedDates:['2026-12-01']}}},trusted).action,'deny');
});
