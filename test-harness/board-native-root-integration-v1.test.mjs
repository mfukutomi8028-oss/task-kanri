import test from 'node:test';
import assert from 'node:assert/strict';
import * as recurrence from '../board-recurring-task-v1.mjs';
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const uuid='01234567-89ab-4def-8123-456789abcdef';
const id='native-task-v1-0123456789ab4def8123456789abcdef';
const root='rooms/room-a/';
const task={id,title:'Synthetic task',revision:1,createdBy:'Alice',updatedBy:'Alice',createdAt:10,updatedAt:10,status:'Open',recurrence:'none',recurrenceRule:{seriesId:'',generatedCount:0},nextRecurringTaskId:'',recurringParentId:'',operationId:''};
test('formal task ID generation uses the reserved namespace and never falls back to a legacy ID',()=>{
 assert.equal(recurrence.createFormalNativeRootId(()=>uuid),id);
 for(const value of ['invalid','0123456789abcdef0123456789abcdef','01234567-89AB-4DEF-8123-456789ABCDEF',null])assert.throws(()=>recurrence.createFormalNativeRootId(()=>value),/write-not-available/);
 assert.throws(()=>recurrence.createFormalNativeRootId(()=>{throw Error('unavailable');}),/write-not-available/);
 assert.match(recurrence.createFormalNativeRootId(),/^native-task-v1-[0-9a-f]{32}$/);
});
test('formal task creation patch reuses the proven native planner without changing legacy message IDs',()=>{
 const base={scope,roomId:scope.roomId};
 const native=recurrence.planFormalTaskCreation({...base,task});
 assert.deepEqual(native,recurrence.planFormalNativeRootCreation({...base,task}));
 const recurring={...task,recurrence:'daily',recurrenceRule:{seriesId:id,generatedCount:0}};
 assert.deepEqual(recurrence.planFormalTaskCreation({...base,task:recurring}),recurrence.planFormalNativeRootCreation({...base,task:recurring}));
 const old={...task,id:'-0123456789abcdefghi'};
 assert.deepEqual(recurrence.planFormalTaskCreation({...base,task:old}),{ok:true,patch:{[root+'tasks/'+old.id]:old}});
 const oldRecurring={...old,recurrence:'weekly',recurrenceRule:{seriesId:old.id,generatedCount:0}};
 assert.deepEqual(recurrence.planFormalTaskCreation({...base,task:oldRecurring}),{ok:true,patch:{[root+'tasks/'+old.id]:oldRecurring,[root+'taskRefsV1/'+old.id+'/tasks/'+old.id+'/recurrenceSeriesId']:true}});
});
test('formal creation planner rejects malformed native identities, descendants and mismatched series',()=>{
 for(const changed of [{id:'native-task-v1-bad'},{id:'rec-'+id+'-2026-12-21'},{revision:2},{recurringParentId:'parent'},{nextRecurringTaskId:'child'},{recurrence:'daily',recurrenceRule:{seriesId:'other',generatedCount:0}}]){
  assert.equal(recurrence.planFormalTaskCreation({scope,roomId:scope.roomId,task:{...task,...changed}}).ok,false);
 }
 assert.equal(recurrence.planFormalTaskCreation({scope:{...scope,role:'viewer'},roomId:scope.roomId,task}).ok,false);
});
