import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomRecurringTaskCreationV1,planRoomRecurringTaskStatusV1,planRoomRecurringTaskCreationAfterMiddleRemovalV1,planRoomRecurringTaskStatusAfterMiddleRemovalV1,planRoomRecurringTaskStatusAfterStopV1,planRoomRecurringTaskCreationAfterStopV1,planRoomRecurringTaskStatusAfterTailSkipV1,planRoomRecurringTaskCreationAfterTailSkipV1,planRoomRecurringTaskStatusAfterRootRemovalV1,planRoomRecurringTaskStatusAfterRepeatedMiddleRemovalV1,planRoomRecurringTaskCreationAfterRepeatedMiddleRemovalV1} from '../security/staged-task-lifecycle.mjs';
import {reviewRecurringTaskSeriesV1} from '../security/staged-recurring-task-generation-v1.mjs';
import {reviewRecurringRuleUpdateV1,planRoomRecurringRuleUpdateV1,reviewRecurringDeletionV1,planRoomRecurringDeletionV1,reviewRecurringMiddleDeletionV1,planRoomRecurringMiddleDeletionV1,reviewRecurringStoppedDeletionV1,planRoomRecurringStoppedDeletionV1,reviewRecurringTailDeletionV1,planRoomRecurringTailDeletionV1,reviewRecurringRootDeletionV1,planRoomRecurringRootDeletionV1,reviewRecurringRepeatedMiddleDeletionV1,planRoomRecurringRepeatedMiddleDeletionV1} from '../security/staged-recurring-task-scope-v1.mjs';
const trusted={uid:'alice',roomId:'room-a',now:Date.parse('2026-12-05T12:00:00Z')};
const fixture=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice'],categories:['IT']}},shared:{schedules:{keep:{title:'Keep'}}}});
const repeat={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}};
const create={kind:'create',requestId:'create-a',values:{title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:'未着手',priority:'中',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{text:'Check',done:true}],pinned:true,recurrence:'none'},repeat};
function setup(){const r=planRoomRecurringTaskCreationV1(fixture(),create,trusted);assert.equal(r.action,'commit');return r;}
function complete(room,id,revision,op,actor=trusted){const r=planRoomRecurringTaskStatusV1(room,{kind:'recurring-status',requestId:op,taskKey:id,expectedRevision:revision,status:'完了',completedMemo:'Done'},actor);assert.equal(r.action,'commit');return r;}
const edit=(taskKey,expectedRevision,requestId,repeat)=>({kind:'recurring-rule-update',taskKey,expectedRevision,requestId,repeat});
const deletion=(taskKey,expectedRevision,requestId,scope)=>({kind:'recurring-delete',taskKey,expectedRevision,requestId,scope});
test('termination reduction below consumed count preserves occurrences and prevents further generation',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const id=second.successorId,cmd=edit(id,1,'rule-a',{...repeat,rule:{...repeat.rule,count:1}});
  const review=reviewRecurringRuleUpdateV1(second.room,cmd,trusted);assert.equal(review.status,'ready');assert.equal(review.nextDate,'');assert.equal(review.affected.length,3);
  const write={...cmd,confirmation:review.confirmation},saved=planRoomRecurringRuleUpdateV1(second.room,write,trusted);
  assert.equal(saved.action,'commit');assert.equal(saved.room.shared.tasks[id].recurrenceRule.generatedCount,2);assert.equal(saved.room.shared.tasks[id].recurrenceRule.count,1);
  assert.equal(saved.room.shared.tasks[id].recurrenceRule.occurrenceDate,'2027-02-25');assert.equal(saved.room.shared.tasks[root.taskKey].recurrenceRule.generatedCount,1);
  assert.ok(reviewRecurringTaskSeriesV1(saved.room,id,trusted.roomId));
  assert.equal(planRoomRecurringRuleUpdateV1(saved.room,write,trusted).action,'replayed');
  const done=complete(saved.room,id,2,'finish-c',{...trusted,now:Date.parse('2027-02-26T12:00:00Z')});assert.equal(done.successorId,'');
  assert.equal(planRoomRecurringRuleUpdateV1(done.room,write,trusted).action,'replayed');
  assert.equal(planRoomRecurringTaskCreationV1(done.room,create,trusted).action,'replayed');
});
test('cadence change is supported before generation, but generated series require an explicit split',()=>{
  const root=setup(),cmd=edit(root.taskKey,1,'rule-a',{...repeat,rule:{...repeat.rule,interval:2}});
  const review=reviewRecurringRuleUpdateV1(root.room,cmd,trusted);assert.equal(review.status,'ready');assert.equal(review.changeKind,'cadence');
  const write={...cmd,confirmation:review.confirmation},saved=planRoomRecurringRuleUpdateV1(root.room,write,trusted);assert.equal(saved.action,'commit');
  const first=complete(saved.room,root.taskKey,2,'finish-a');assert.equal(first.successorDate,'2027-01-25');
  const changed=edit(first.successorId,1,'rule-b',{...repeat,rule:{...repeat.rule,interval:3}});
  assert.notEqual(reviewRecurringRuleUpdateV1(first.room,changed,trusted).status,'ready');
  const damaged=structuredClone(first.room);damaged.operations.taskLifecycleWrites.alice['rule-a'].previousRuleDigest='0'.repeat(64);assert.equal(reviewRecurringTaskSeriesV1(damaged,root.taskKey,trusted.roomId),null);
});
test('all three deletion scopes preview exact reviewed occurrences; partial removal cannot be committed yet',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  for(const [scope,ids,canApply] of [['one',[first.successorId],false],['following',[first.successorId,second.successorId],false],['all',[root.taskKey,first.successorId,second.successorId],true]]){
    const cmd=deletion(first.successorId,2,'delete-a',scope),review=reviewRecurringDeletionV1(second.room,cmd,trusted);
    assert.equal(review.status,'ready');assert.deepEqual(review.targets.map(r=>r.id),ids);assert.equal(review.canApply,canApply);assert.equal(review.continuationMode,scope==='one'?'keep-existing':'stop');assert.equal(review.survivorCount,3-ids.length);
    if(!canApply)assert.equal(planRoomRecurringDeletionV1(second.room,{...cmd,confirmation:'a'.repeat(64)},trusted).action,'deny');
  }
  const cmd=deletion(second.successorId,1,'delete-tail','one'),review=reviewRecurringDeletionV1(second.room,cmd,trusted);
  assert.equal(review.continuationDate,'2027-03-25');assert.equal(review.continuationMode,'replace-tail');assert.equal(review.survivorCount,2);assert.equal(review.canApply,false);
});
test('full-series deletion is atomic, confirmation-bound, receipt-backed and blocks new dependencies',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),source=structuredClone(first.room);
  source.shared.taskStarts={[first.successorId]:{date:'2027-01-25'},other:{date:''}};
  const cmd=deletion(root.taskKey,2,'delete-a','all'),review=reviewRecurringDeletionV1(source,cmd,trusted);
  assert.equal(review.status,'ready');assert.equal(review.canApply,true);assert.equal(review.startCount,1);
  const write={...cmd,confirmation:review.confirmation};
  const changed=structuredClone(source);changed.shared.tasks[first.successorId].title='Concurrent edit';
  assert.equal(planRoomRecurringDeletionV1(changed,write,trusted).action,'deny');
  const linked=structuredClone(source);linked.personal={bob:{inbox:{n:{taskId:first.successorId,title:'Private'}}}};
  assert.equal(reviewRecurringDeletionV1(linked,cmd,trusted).canApply,false);
  assert.equal(planRoomRecurringDeletionV1(linked,write,trusted).action,'deny');
  assert.equal(planRoomRecurringDeletionV1(source,write,{...trusted,uid:'bob'}).action,'deny');
  const before=structuredClone(source),saved=planRoomRecurringDeletionV1(source,write,trusted);assert.equal(saved.action,'commit');
  assert.equal(Object.hasOwn(saved.room.shared,'tasks'),false);assert.deepEqual(saved.room.shared.taskStarts,{other:{date:''}});assert.deepEqual(saved.room.shared.schedules,source.shared.schedules);
  assert.equal(saved.room.operations.taskLifecycleTombstones[root.taskKey],3);assert.equal(saved.room.operations.taskLifecycleTombstones[first.successorId],2);assert.deepEqual(source,before);
  assert.equal(planRoomRecurringDeletionV1(saved.room,write,trusted).action,'replayed');
  assert.equal(planRoomRecurringDeletionV1(saved.room,{...write,scope:'following'},trusted).action,'deny');
  const damaged=structuredClone(saved.room);delete damaged.operations.taskLifecycleTombstones[first.successorId];assert.equal(planRoomRecurringDeletionV1(damaged,write,trusted).action,'deny');
});

test('isolated middle removal proof preview does not authorize persistence',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd=deletion(first.successorId,2,'middle-proof','one'),before=structuredClone(second.room);
  const review=reviewRecurringDeletionV1(second.room,cmd,actor);
  assert.equal(review.status,'ready');assert.equal(review.survivorProofReady,true);assert.equal(review.canApply,false);assert.equal(Object.hasOwn(review,'confirmation'),false);assert.deepEqual(second.room,before);
  assert.equal(planRoomRecurringDeletionV1(second.room,{...cmd,confirmation:'a'.repeat(64)},actor).action,'deny');
  const linked=structuredClone(second.room);linked.personal={bob:{inbox:{n:{taskId:first.successorId,title:'Private'}}}};
  assert.equal(reviewRecurringDeletionV1(linked,cmd,actor).survivorProofReady,false);
});

test('explicit middle deletion is atomic and replays the exact confirmation only',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const source=second.room,actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd={kind:'recurring-middle-delete',taskKey:first.successorId,expectedRevision:2,requestId:'middle-commit',scope:'one'},before=structuredClone(source);
  const review=reviewRecurringMiddleDeletionV1(source,cmd,actor);assert.equal(review.status,'ready');assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation},later={...actor,now:actor.now+60000};
  assert.equal(planRoomRecurringDeletionV1(source,write,later).action,'deny');
  const saved=planRoomRecurringMiddleDeletionV1(source,write,later);assert.equal(saved.action,'commit');assert.deepEqual(source,before);
  const rows=saved.room.shared.tasks,ops=saved.room.operations;
  assert.equal(Object.hasOwn(rows,first.successorId),false);assert.equal(rows[root.taskKey].nextRecurringTaskId,second.successorId);assert.equal(rows[second.successorId].recurringParentId,root.taskKey);
  assert.equal(rows[second.successorId].recurrenceRule.generatedCount,2);assert.equal(ops.taskLifecycleTombstones[first.successorId],3);
  assert.equal(ops.taskLifecycleWrites.alice['middle-commit'].committedAt,later.now);assert.equal(ops.taskLifecycleWrites.alice['middle-commit'].proofDigest,ops.recurringMiddleRemovalsV1.alice['middle-commit'].proofDigest);
  assert.equal(planRoomRecurringMiddleDeletionV1(saved.room,write,{...later,now:later.now+60000}).action,'replayed');
  for(const change of [{confirmation:'b'.repeat(64)},{scope:'all'},{expectedRevision:3}])assert.equal(planRoomRecurringMiddleDeletionV1(saved.room,{...write,...change},later).action,'deny');
  for(const change of [r=>delete r.operations.taskLifecycleTombstones[first.successorId],r=>delete r.operations.recurringMiddleRemovalsV1,r=>r.personal={bob:{inbox:{n:{taskId:first.successorId}}}}]){
    const damaged=structuredClone(saved.room);change(damaged);assert.equal(planRoomRecurringMiddleDeletionV1(damaged,write,later).action,'deny');
  }
  const suspended=structuredClone(saved.room);suspended.internal.identities.alice.suspendedAt=later.now;assert.equal(planRoomRecurringMiddleDeletionV1(suspended,write,later).action,'deny');
  assert.equal(planRoomRecurringTaskStatusV1(saved.room,{kind:'recurring-status',taskKey:second.successorId,expectedRevision:2,requestId:'not-connected',status:'完了',completedMemo:''},later).action,'deny');
});
test('explicit middle deletion denies stale data, dependencies and unsupported scope before commit',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const source=second.room,actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd={kind:'recurring-middle-delete',taskKey:first.successorId,expectedRevision:2,requestId:'middle-commit',scope:'one'};
  const review=reviewRecurringMiddleDeletionV1(source,cmd,actor);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation};
  for(const change of [r=>r.shared.tasks[root.taskKey].title='Concurrent edit',r=>r.shared.taskStarts={[first.successorId]:{date:''}},r=>r.shared.schedules.s={relatedTaskId:first.successorId},r=>r.personal={bob:{inbox:{n:{taskId:first.successorId}}}}]){
    const changed=structuredClone(source);change(changed);assert.equal(planRoomRecurringMiddleDeletionV1(changed,write,actor).action,'deny');
  }
  assert.equal(reviewRecurringMiddleDeletionV1(source,cmd,{...actor,uid:'bob'}).status,'forbidden');
  assert.notEqual(reviewRecurringMiddleDeletionV1(source,{...cmd,taskKey:root.taskKey,expectedRevision:2},actor).canApply,true);
  assert.notEqual(reviewRecurringMiddleDeletionV1(source,{...cmd,taskKey:second.successorId,expectedRevision:1},actor).canApply,true);
  assert.notEqual(reviewRecurringMiddleDeletionV1(source,{...cmd,scope:'following'},actor).canApply,true);
});

test('committed middle-removal series continues status changes and later generation through the isolated planner',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd={kind:'recurring-middle-delete',taskKey:first.successorId,expectedRevision:2,requestId:'middle-commit',scope:'one'};
  const review=reviewRecurringMiddleDeletionV1(second.room,cmd,actor);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation},saved=planRoomRecurringMiddleDeletionV1(second.room,write,actor);assert.equal(saved.action,'commit');
  const later={...actor,now:Date.parse('2027-02-26T12:00:00Z')},intent={kind:'recurring-status',taskKey:second.successorId,expectedRevision:2,requestId:'finish-c',status:'完了',completedMemo:''},before=structuredClone(saved.room);
  assert.equal(planRoomRecurringTaskStatusV1(saved.room,intent,later).action,'deny');
  const next=planRoomRecurringTaskStatusAfterMiddleRemovalV1(saved.room,intent,later);assert.equal(next.action,'commit');assert.deepEqual(saved.room,before);
  assert.equal(next.successorDate,'2027-03-25');assert.equal(next.room.shared.tasks[next.successorId].recurrenceRule.generatedCount,3);assert.equal(Object.hasOwn(next.room.shared.tasks,first.successorId),false);
  assert.equal(planRoomRecurringTaskStatusAfterMiddleRemovalV1(next.room,intent,later).action,'replayed');
  const reopened={...intent,expectedRevision:3,requestId:'reopen-c',status:'未着手'},reopen=planRoomRecurringTaskStatusAfterMiddleRemovalV1(next.room,reopened,{...later,now:later.now+1});assert.equal(reopen.action,'commit');assert.equal(reopen.successorId,'');
  const old={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:1,requestId:'finish-a',status:'完了',completedMemo:'Done'};
  const oldReplay=planRoomRecurringTaskStatusAfterMiddleRemovalV1(reopen.room,old,later);assert.equal(oldReplay.action,'replayed');assert.equal(oldReplay.successorId,first.successorId);assert.equal(Object.hasOwn(reopen.room.shared.tasks,oldReplay.successorId),false);
  assert.equal(planRoomRecurringTaskCreationAfterMiddleRemovalV1(reopen.room,create,later).action,'replayed');
  assert.equal(planRoomRecurringTaskCreationAfterMiddleRemovalV1(reopen.room,{...create,requestId:'new-root'},later).action,'deny');
  assert.equal(planRoomRecurringMiddleDeletionV1(reopen.room,write,later).action,'replayed');
});
test('isolated status continuation requires both valid committed deletion proof and current editor authority',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd={kind:'recurring-middle-delete',taskKey:first.successorId,expectedRevision:2,requestId:'middle-commit',scope:'one'};
  const review=reviewRecurringMiddleDeletionV1(second.room,cmd,actor);assert.equal(review.canApply,true);
  const saved=planRoomRecurringMiddleDeletionV1(second.room,{...cmd,confirmation:review.confirmation},actor);assert.equal(saved.action,'commit');
  const later={...actor,now:Date.parse('2027-02-26T12:00:00Z')},intent={kind:'recurring-status',taskKey:second.successorId,expectedRevision:2,requestId:'finish-c',status:'完了',completedMemo:''};
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['middle-commit'],r=>r.operations.taskLifecycleWrites.alice['middle-commit'].confirmation='b'.repeat(64),r=>delete r.operations.taskLifecycleTombstones[first.successorId],r=>r.personal={bob:{inbox:{n:{taskId:first.successorId}}}},r=>r.internal.identities.alice.suspendedAt=later.now]){
    const damaged=structuredClone(saved.room);change(damaged);assert.equal(planRoomRecurringTaskStatusAfterMiddleRemovalV1(damaged,intent,later).action,'deny');
  }
  assert.equal(planRoomRecurringTaskStatusAfterMiddleRemovalV1(saved.room,intent,{...later,uid:'bob'}).action,'deny');
  assert.equal(planRoomRecurringTaskStatusAfterMiddleRemovalV1(second.room,intent,later).action,'deny');
  assert.equal(planRoomRecurringTaskStatusAfterMiddleRemovalV1(saved.room,{...intent,taskKey:first.successorId},later).action,'deny');
});

test('following deletion previews a stopped suffix but does not grant write authority',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd=deletion(first.successorId,2,'stop-a','following'),before=structuredClone(second.room);
  const review=reviewRecurringDeletionV1(second.room,cmd,actor);assert.equal(review.status,'ready');assert.equal(review.stopProofReady,true);assert.equal(review.canApply,false);assert.equal(Object.hasOwn(review,'confirmation'),false);assert.deepEqual(second.room,before);
  assert.equal(planRoomRecurringDeletionV1(second.room,{...cmd,confirmation:'a'.repeat(64)},actor).action,'deny');
  const linked=structuredClone(second.room);linked.personal={bob:{inbox:{n:{taskId:second.successorId}}}};
  assert.equal(reviewRecurringDeletionV1(linked,cmd,actor).stopProofReady,false);
});

test('isolated following deletion binds the entire suffix and permits exact replay without generation',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const source=second.room,actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd={kind:'recurring-stop-delete',taskKey:first.successorId,expectedRevision:2,requestId:'stop-commit',scope:'following'},before=structuredClone(source);
  const review=reviewRecurringStoppedDeletionV1(source,cmd,actor);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation},later={...actor,now:actor.now+60000};
  assert.equal(planRoomRecurringDeletionV1(source,write,later).action,'deny');
  const stopped=planRoomRecurringStoppedDeletionV1(source,write,later);assert.equal(stopped.action,'commit');assert.deepEqual(source,before);
  assert.equal(stopped.room.shared.tasks[root.taskKey].nextRecurringTaskId,'');assert.equal(Object.hasOwn(stopped.room.shared.tasks,first.successorId),false);assert.equal(Object.hasOwn(stopped.room.shared.tasks,second.successorId),false);
  assert.equal(stopped.room.operations.recurringStoppedSuffixV1.alice['stop-commit'].consumedCount,2);
  assert.equal(planRoomRecurringStoppedDeletionV1(stopped.room,write,later).action,'replayed');
  const parent=stopped.room.shared.tasks[root.taskKey],reopen={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:parent.revision,requestId:'reopen-stop',status:'未着手',completedMemo:''};
  const reopened=planRoomRecurringTaskStatusAfterStopV1(stopped.room,reopen,{...later,now:later.now+1});assert.equal(reopened.action,'commit');assert.equal(reopened.successorId,'');
  const done={...reopen,expectedRevision:reopened.revision,requestId:'finish-stop',status:'完了'};
  const completed=planRoomRecurringTaskStatusAfterStopV1(reopened.room,done,{...later,now:later.now+2});assert.equal(completed.action,'commit');assert.equal(completed.successorId,'');assert.equal(completed.room.shared.tasks[root.taskKey].recurrenceRule.generatedCount,1);
  assert.equal(planRoomRecurringStoppedDeletionV1(completed.room,write,later).action,'replayed');
  assert.equal(planRoomRecurringTaskCreationAfterStopV1(completed.room,create,later).action,'replayed');
  assert.equal(planRoomRecurringTaskStatusAfterStopV1(completed.room,done,later).action,'replayed');
  const original={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:1,requestId:'finish-a',status:'完了',completedMemo:'Done'};
  assert.equal(planRoomRecurringTaskStatusAfterStopV1(completed.room,original,later).successorId,first.successorId);
  assert.equal(Object.hasOwn(completed.room.shared.tasks,first.successorId),false);
});
test('isolated stop requires current authority, exact confirmation and intact dependency evidence',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),source=first.room,actor={...trusted,now:trusted.now+100},cmd={kind:'recurring-stop-delete',taskKey:first.successorId,expectedRevision:1,requestId:'stop-commit',scope:'following'};
  const review=reviewRecurringStoppedDeletionV1(source,cmd,actor);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation};
  for(const change of [r=>r.shared.tasks[root.taskKey].title='Changed',r=>r.shared.taskStarts={[first.successorId]:{date:''}},r=>r.personal={bob:{note:first.successorId}}]){
    const changed=structuredClone(source);change(changed);assert.equal(planRoomRecurringStoppedDeletionV1(changed,write,actor).action,'deny');
  }
  assert.equal(planRoomRecurringStoppedDeletionV1(source,write,{...actor,uid:'bob'}).action,'deny');
  const saved=planRoomRecurringStoppedDeletionV1(source,write,actor);assert.equal(saved.action,'commit');
  assert.equal(planRoomRecurringStoppedDeletionV1(saved.room,{...write,confirmation:'b'.repeat(64)},actor).action,'deny');
  const reopen={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:saved.room.shared.tasks[root.taskKey].revision,requestId:'reopen-stop',status:'未着手',completedMemo:''};
  const damaged=structuredClone(saved.room);delete damaged.operations.taskLifecycleWrites.alice['stop-commit'];
  assert.equal(planRoomRecurringTaskStatusAfterStopV1(damaged,reopen,actor).action,'deny');
  assert.equal(planRoomRecurringTaskStatusV1(saved.room,reopen,actor).action,'deny');
  assert.equal(planRoomRecurringTaskStatusAfterStopV1(saved.room,reopen,{...actor,uid:'bob'}).action,'deny');
});

test('last occurrence preview supports replacement and exhaustion without enabling persistence',()=>{
  for(const count of [1,4]){
    const root=planRoomRecurringTaskCreationV1(fixture(),{...create,repeat:{...repeat,rule:{...repeat.rule,count}}},trusted);assert.equal(root.action,'commit');
    const first=complete(root.room,root.taskKey,1,'finish-a'),actor={...trusted,now:Date.parse('2027-01-26T12:00:00Z')};
    const cmd=deletion(first.successorId,1,'skip-tail','one'),before=structuredClone(first.room);
    const review=reviewRecurringDeletionV1(first.room,cmd,actor);
    assert.equal(review.status,'ready');assert.equal(review.continuationMode,count===1?'exhausted':'replace-tail');assert.equal(review.continuationDate,count===1?'':'2027-02-25');assert.equal(review.tailProofReady,true);assert.equal(review.canApply,false);assert.equal(Object.hasOwn(review,'confirmation'),false);
    assert.deepEqual(first.room,before);assert.equal(planRoomRecurringDeletionV1(first.room,{...cmd,confirmation:'a'.repeat(64)},actor).action,'deny');
  }
});

test('isolated tail deletion and subsequent generation preserve history and replay exactly',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),source=first.room,actor={...trusted,now:Date.parse('2027-01-26T12:00:00Z')};
  const cmd={kind:'recurring-tail-delete',taskKey:first.successorId,expectedRevision:1,requestId:'tail-commit',scope:'one'},before=structuredClone(source);
  const review=reviewRecurringTailDeletionV1(source,cmd,actor);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation};
  const skipped=planRoomRecurringTailDeletionV1(source,write,{...actor,now:actor.now+1});assert.equal(skipped.action,'commit');assert.deepEqual(source,before);
  assert.equal(skipped.successorDate,'2027-02-25');assert.equal(skipped.room.shared.tasks[skipped.successorId].recurrenceRule.generatedCount,2);
  assert.equal(Object.hasOwn(skipped.room.shared.tasks,first.successorId),false);
  assert.equal(planRoomRecurringDeletionV1(source,write,actor).action,'deny');
  assert.equal(planRoomRecurringTailDeletionV1(skipped.room,write,actor).action,'replayed');
  const done={kind:'recurring-status',taskKey:skipped.successorId,expectedRevision:1,requestId:'finish-replacement',status:'完了',completedMemo:''};
  const later={...actor,now:Date.parse('2027-02-26T12:00:00Z')};
  assert.equal(planRoomRecurringTaskStatusV1(skipped.room,done,later).action,'deny');
  const generated=planRoomRecurringTaskStatusAfterTailSkipV1(skipped.room,done,later);assert.equal(generated.action,'commit');assert.equal(generated.successorDate,'2027-03-25');assert.equal(generated.room.shared.tasks[generated.successorId].recurrenceRule.generatedCount,3);
  assert.equal(planRoomRecurringTaskStatusAfterTailSkipV1(generated.room,done,later).action,'replayed');
  assert.equal(planRoomRecurringTailDeletionV1(generated.room,write,later).successorId,skipped.successorId);
  assert.equal(planRoomRecurringTaskCreationAfterTailSkipV1(generated.room,create,later).action,'replayed');
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['tail-commit'],r=>r.shared.tasks[skipped.successorId].title='Changed',r=>r.operations.taskLifecycleWrites.alice['finish-replacement'].digest='b'.repeat(64),r=>r.shared.tasks[first.successorId]={id:first.successorId}]){
    const damaged=structuredClone(generated.room);change(damaged);assert.equal(planRoomRecurringTailDeletionV1(damaged,write,later).action,'deny');
  }
});
test('exhausted tail skip permits only later status changes, never regeneration',()=>{
  const root=planRoomRecurringTaskCreationV1(fixture(),{...create,repeat:{...repeat,rule:{...repeat.rule,count:1}}},trusted);assert.equal(root.action,'commit');
  const first=complete(root.room,root.taskKey,1,'finish-a'),actor={...trusted,now:Date.parse('2027-01-26T12:00:00Z')};
  const cmd={kind:'recurring-tail-delete',taskKey:first.successorId,expectedRevision:1,requestId:'tail-commit',scope:'one'};
  const review=reviewRecurringTailDeletionV1(first.room,cmd,actor);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation},skipped=planRoomRecurringTailDeletionV1(first.room,write,actor);
  assert.equal(skipped.action,'commit');assert.equal(skipped.successorId,'');
  const reopen={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:skipped.room.shared.tasks[root.taskKey].revision,requestId:'reopen',status:'未着手',completedMemo:''};
  assert.equal(planRoomRecurringTaskStatusAfterTailSkipV1(skipped.room,reopen,{...actor,uid:'bob'}).action,'deny');
  const opened=planRoomRecurringTaskStatusAfterTailSkipV1(skipped.room,reopen,actor);assert.equal(opened.action,'commit');
  const done={...reopen,expectedRevision:opened.revision,requestId:'done',status:'完了'};
  const completed=planRoomRecurringTaskStatusAfterTailSkipV1(opened.room,done,actor);assert.equal(completed.action,'commit');assert.equal(completed.successorId,'');assert.equal(completed.room.shared.tasks[root.taskKey].recurrenceRule.generatedCount,1);
  assert.equal(planRoomRecurringTailDeletionV1(completed.room,write,actor).action,'replayed');
});

test('original root single deletion previews preserved identity without granting write permission',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const source=second.room,actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},cmd=deletion(root.taskKey,2,'root-remove','one'),before=structuredClone(source);
  const review=reviewRecurringDeletionV1(source,cmd,actor);
  assert.equal(review.status,'ready');assert.equal(review.continuationMode,'keep-existing');assert.equal(review.survivorCount,2);assert.equal(review.rootProofReady,true);assert.equal(review.canApply,false);assert.equal(Object.hasOwn(review,'confirmation'),false);
  assert.deepEqual(source,before);assert.equal(planRoomRecurringDeletionV1(source,{...cmd,confirmation:'a'.repeat(64)},actor).action,'deny');
  const linked=structuredClone(source);linked.personal={bob:{note:root.taskKey}};
  assert.equal(reviewRecurringDeletionV1(linked,cmd,actor).rootProofReady,false);
});

test('isolated root removal retains the reviewed series and continues subsequent status generation',()=>{
  for(const existing of [true,false]){
    const root=setup(),first=existing?complete(root.room,root.taskKey,1,'finish-a'):null,source=first?.room??root.room;
    const actor={...trusted,now:Date.parse('2027-01-10T12:00:00Z')},cmd={kind:'recurring-root-delete',taskKey:root.taskKey,expectedRevision:existing?2:1,requestId:'root-commit',scope:'one'},before=structuredClone(source);
    const review=reviewRecurringRootDeletionV1(source,cmd,actor);assert.equal(review.canApply,true);
    const write={...cmd,confirmation:review.confirmation};
    assert.equal(planRoomRecurringDeletionV1(source,write,actor).action,'deny');
    const saved=planRoomRecurringRootDeletionV1(source,write,{...actor,now:actor.now+1});assert.equal(saved.action,'commit');assert.deepEqual(source,before);
    const head=existing?first.successorId:saved.successorId;
    assert.equal(Object.hasOwn(saved.room.shared.tasks,root.taskKey),false);
    assert.equal(saved.room.shared.tasks[head].recurringParentId,'');
    assert.equal(saved.room.shared.tasks[head].recurrenceRule.seriesId,root.taskKey);
    const done={kind:'recurring-status',taskKey:head,expectedRevision:saved.room.shared.tasks[head].revision,requestId:'finish-root-head',status:'完了',completedMemo:''};
    const later={...actor,now:Date.parse('2027-01-26T12:00:00Z')};
    assert.equal(planRoomRecurringTaskStatusV1(saved.room,done,later).action,'deny');
    assert.equal(planRoomRecurringTaskStatusAfterRootRemovalV1(saved.room,done,{...later,uid:'bob'}).action,'deny');
    const generated=planRoomRecurringTaskStatusAfterRootRemovalV1(saved.room,done,later);assert.equal(generated.action,'commit');assert.equal(generated.successorDate,'2027-02-25');assert.equal(generated.room.shared.tasks[generated.successorId].recurrenceRule.generatedCount,2);
    assert.equal(planRoomRecurringTaskStatusAfterRootRemovalV1(generated.room,done,later).action,'replayed');
    assert.equal(planRoomRecurringRootDeletionV1(generated.room,write,later).action,'replayed');
    assert.equal(planRoomRecurringRootDeletionV1(generated.room,{...write,confirmation:'b'.repeat(64)},later).action,'deny');
    assert.equal(planRoomRecurringTaskStatusAfterRootRemovalV1(generated.room,{...done,taskKey:root.taskKey},later).action,'deny');
    for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['root-commit'],r=>r.operations.taskLifecycleWrites.alice['create-a'].recurrenceDigest='b'.repeat(64),r=>r.shared.tasks[root.taskKey]={id:root.taskKey}]){
      const damaged=structuredClone(generated.room);change(damaged);assert.equal(planRoomRecurringRootDeletionV1(damaged,write,later).action,'deny');
    }
  }
});

test('root deletion preserves earlier rule changes and their exact receipts in the isolated planner',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a');
  const actor={...trusted,now:Date.parse('2027-01-10T12:00:00Z')};
  const changed=edit(first.successorId,1,'rule-before-root-delete',{...repeat,rule:{...repeat.rule,count:2}});
  const ruleReview=reviewRecurringRuleUpdateV1(first.room,changed,actor);assert.equal(ruleReview.status,'ready');
  const edited=planRoomRecurringRuleUpdateV1(first.room,{...changed,confirmation:ruleReview.confirmation},actor);assert.equal(edited.action,'commit');
  const cmd={kind:'recurring-root-delete',taskKey:root.taskKey,expectedRevision:edited.room.shared.tasks[root.taskKey].revision,requestId:'root-after-rule',scope:'one'};
  const later={...actor,now:actor.now+1000},review=reviewRecurringRootDeletionV1(edited.room,cmd,later);assert.equal(review.canApply,true);
  const write={...cmd,confirmation:review.confirmation},saved=planRoomRecurringRootDeletionV1(edited.room,write,later);assert.equal(saved.action,'commit');
  const proof=saved.room.operations.recurringRootRemovalsV1.alice['root-after-rule'];assert.equal(proof.ruleUpdates.length,1);assert.equal(proof.ruleUpdates[0].op,'rule-before-root-delete');
  assert.equal(saved.room.shared.tasks[first.successorId].recurrenceRule.count,2);
  const done={kind:'recurring-status',taskKey:first.successorId,expectedRevision:saved.room.shared.tasks[first.successorId].revision,requestId:'finish-head-after-rule',status:'完了',completedMemo:''};
  const generated=planRoomRecurringTaskStatusAfterRootRemovalV1(saved.room,done,{...later,now:Date.parse('2027-01-26T12:00:00Z')});assert.equal(generated.action,'commit');assert.equal(generated.successorDate,'2027-02-25');
  const last={...done,taskKey:generated.successorId,expectedRevision:1,requestId:'finish-last-after-rule'};
  const finished=planRoomRecurringTaskStatusAfterRootRemovalV1(generated.room,last,{...later,now:Date.parse('2027-02-26T12:00:00Z')});assert.equal(finished.action,'commit');assert.equal(finished.successorId,'');
  assert.equal(planRoomRecurringRootDeletionV1(finished.room,write,later).action,'replayed');
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['rule-before-root-delete'],r=>r.operations.taskLifecycleWrites.alice['rule-before-root-delete'].digest='d'.repeat(64),r=>r.operations.taskLifecycleWrites.alice['rule-before-root-delete'].previousRuleJson='{}']){
    const damaged=structuredClone(finished.room);change(damaged);assert.equal(planRoomRecurringRootDeletionV1(damaged,write,later).action,'deny');
  }
});
test('sole root deletion derives replacement from a previously changed cadence',()=>{
  const root=setup(),actor={...trusted,now:Date.parse('2027-01-10T12:00:00Z')};
  const changed=edit(root.taskKey,1,'change-cadence',{...repeat,rule:{...repeat.rule,monthDay:20}});
  const ruleReview=reviewRecurringRuleUpdateV1(root.room,changed,actor);assert.equal(ruleReview.status,'ready');
  const edited=planRoomRecurringRuleUpdateV1(root.room,{...changed,confirmation:ruleReview.confirmation},actor);assert.equal(edited.action,'commit');
  const cmd={kind:'recurring-root-delete',taskKey:root.taskKey,expectedRevision:2,requestId:'root-after-cadence',scope:'one'};
  const later={...actor,now:actor.now+1000},review=reviewRecurringRootDeletionV1(edited.room,cmd,later);assert.equal(review.canApply,true);
  const saved=planRoomRecurringRootDeletionV1(edited.room,{...cmd,confirmation:review.confirmation},later);assert.equal(saved.action,'commit');assert.equal(saved.successorDate,'2027-01-20');assert.equal(saved.room.shared.tasks[saved.successorId].recurrenceRule.monthDay,20);
});

test('independent series keep their committed partial-removal proofs and replay across removal types',()=>{
  const first=setup(),second=planRoomRecurringTaskCreationV1(first.room,{...create,requestId:'create-other'},trusted);assert.equal(second.action,'commit');
  const a=complete(second.room,first.taskKey,1,'finish-series-a'),b=complete(a.room,second.taskKey,1,'finish-series-b');
  const actor={...trusted,now:Date.parse('2027-01-10T12:00:00Z')};
  const rootDelete={kind:'recurring-root-delete',taskKey:first.taskKey,expectedRevision:2,requestId:'delete-root-a',scope:'one'};
  const ar=reviewRecurringRootDeletionV1(b.room,rootDelete,actor);assert.equal(ar.canApply,true);
  const aw={...rootDelete,confirmation:ar.confirmation},savedA=planRoomRecurringRootDeletionV1(b.room,aw,actor);assert.equal(savedA.action,'commit');
  const stopDelete={kind:'recurring-stop-delete',taskKey:b.successorId,expectedRevision:1,requestId:'stop-series-b',scope:'following'};
  const br=reviewRecurringStoppedDeletionV1(savedA.room,stopDelete,actor);assert.equal(br.canApply,true);
  const bw={...stopDelete,confirmation:br.confirmation},savedB=planRoomRecurringStoppedDeletionV1(savedA.room,bw,actor);assert.equal(savedB.action,'commit');
  assert.deepEqual(savedB.room.operations.recurringRootRemovalsV1,savedA.room.operations.recurringRootRemovalsV1);
  assert.equal(planRoomRecurringRootDeletionV1(savedB.room,aw,actor).action,'replayed');
  assert.equal(planRoomRecurringStoppedDeletionV1(savedB.room,bw,actor).action,'replayed');
  assert.equal(Object.hasOwn(savedB.room.shared.tasks,first.taskKey),false);
  assert.equal(Object.hasOwn(savedB.room.shared.tasks,b.successorId),false);
});

test('isolated authenticated repeated interior deletion binds confirmation and preserves status and creation replay',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')}),third=complete(second.room,second.successorId,1,'finish-c',{...trusted,now:Date.parse('2027-02-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-02-27T12:00:00Z')};
  const a={kind:'recurring-middle-delete',taskKey:first.successorId,expectedRevision:2,requestId:'remove-a',scope:'one'};
  const preview=reviewRecurringMiddleDeletionV1(third.room,a,actor);assert.equal(preview.canApply,true);
  const aw={...a,confirmation:preview.confirmation},saved=planRoomRecurringMiddleDeletionV1(third.room,aw,actor);assert.equal(saved.action,'commit');
  const b={kind:'recurring-middle-delete',taskKey:second.successorId,expectedRevision:saved.room.shared.tasks[second.successorId].revision,requestId:'remove-b',scope:'one'},before=structuredClone(saved.room);
  const reviewed=reviewRecurringRepeatedMiddleDeletionV1(saved.room,b,actor);assert.equal(reviewed.canApply,true);
  const bw={...b,confirmation:reviewed.confirmation};assert.equal(planRoomRecurringMiddleDeletionV1(saved.room,bw,actor).action,'deny');
  assert.equal(planRoomRecurringRepeatedMiddleDeletionV1(saved.room,bw,{...actor,uid:'bob'}).action,'deny');
  assert.equal(planRoomRecurringRepeatedMiddleDeletionV1(saved.room,{...bw,confirmation:'b'.repeat(64)},actor).action,'deny');
  const removed=planRoomRecurringRepeatedMiddleDeletionV1(saved.room,bw,{...actor,now:actor.now+1});assert.equal(removed.action,'commit');assert.deepEqual(saved.room,before);
  assert.equal(removed.room.shared.tasks[root.taskKey].nextRecurringTaskId,third.successorId);
  const status={kind:'recurring-status',taskKey:third.successorId,expectedRevision:removed.room.shared.tasks[third.successorId].revision,requestId:'finish-d',status:'完了',completedMemo:''};
  const later={...actor,now:Date.parse('2027-03-26T12:00:00Z')};
  const generated=planRoomRecurringTaskStatusAfterRepeatedMiddleRemovalV1(removed.room,status,later);assert.equal(generated.action,'commit');assert.equal(generated.successorDate,'2027-04-25');assert.equal(generated.room.shared.tasks[generated.successorId].recurrenceRule.generatedCount,4);
  assert.equal(planRoomRecurringRepeatedMiddleDeletionV1(generated.room,aw,later).action,'replayed');assert.equal(planRoomRecurringRepeatedMiddleDeletionV1(generated.room,bw,later).action,'replayed');
  assert.equal(planRoomRecurringTaskCreationAfterRepeatedMiddleRemovalV1(generated.room,create,later).action,'replayed');
  const original={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:1,requestId:'finish-a',status:'完了',completedMemo:'Done'};
  assert.equal(planRoomRecurringTaskStatusAfterRepeatedMiddleRemovalV1(generated.room,original,later).successorId,first.successorId);
  assert.equal(Object.hasOwn(generated.room.shared.tasks,first.successorId),false);assert.equal(Object.hasOwn(generated.room.shared.tasks,second.successorId),false);
});

import {reviewRecurringUnifiedDeletionV1,planRoomRecurringUnifiedDeletionV1} from '../security/staged-recurring-task-scope-v1.mjs';
test('common deletion entry preserves all three scopes and exact existing receipts',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-01-27T12:00:00Z')},room=second.room,before=structuredClone(room),ids=[root.taskKey,first.successorId,second.successorId];
  const cases=[
    ['one',ids[0],2,'root',[ids[0]]],
    ['one',ids[1],2,'middle',[ids[1]]],
    ['one',ids[2],1,'tail',[ids[2]]],
    ['following',ids[1],2,'stop',ids.slice(1)],
    ['following',ids[0],2,'whole',ids],
    ['all',ids[1],2,'whole',ids]
  ];
  for(const [index,[scope,id,rev,mode,removed]] of cases.entries()){
    const cmd=deletion(id,rev,'unified-'+index,scope),review=reviewRecurringUnifiedDeletionV1(room,cmd,actor);
    assert.equal(review.status,'ready');assert.equal(review.canApply,true);assert.equal(review.mode,mode);assert.deepEqual(review.targets.map(row=>row.id),removed);
    const write={...cmd,mode:review.mode,confirmation:review.confirmation};
    assert.equal(planRoomRecurringUnifiedDeletionV1(room,{...write,mode:mode==='whole'?'middle':'whole'},actor).action,'deny');
    assert.equal(planRoomRecurringUnifiedDeletionV1(room,write,{...actor,uid:'bob'}).action,'deny');
    assert.equal(planRoomRecurringUnifiedDeletionV1(room,{...write,confirmation:'a'.repeat(64)},actor).action,'deny');
    const saved=planRoomRecurringUnifiedDeletionV1(room,write,actor);assert.equal(saved.action,'commit');
    for(const removedId of removed){assert.equal(Object.hasOwn(saved.room.shared.tasks??{},removedId),false);assert.ok(saved.room.operations.taskLifecycleTombstones[removedId]>0);}
    assert.deepEqual(room,before);assert.equal(planRoomRecurringUnifiedDeletionV1(saved.room,write,actor).action,'replayed');
  }
  const linked=structuredClone(room);linked.personal={bob:{inbox:{n:{taskId:ids[1],title:'Private'}}}};
  const blocked=reviewRecurringUnifiedDeletionV1(linked,deletion(ids[1],2,'blocked','one'),actor);
  assert.notEqual(blocked.canApply,true);assert.equal(Object.hasOwn(blocked,'confirmation'),false);assert.equal(Object.hasOwn(blocked,'mode'),false);
});
test('common deletion entry keeps the first interior receipt replayable after a second deletion',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a'),second=complete(first.room,first.successorId,1,'finish-b',{...trusted,now:Date.parse('2027-01-26T12:00:00Z')}),third=complete(second.room,second.successorId,1,'finish-c',{...trusted,now:Date.parse('2027-02-26T12:00:00Z')});
  const actor={...trusted,now:Date.parse('2027-02-27T12:00:00Z')};
  const a=deletion(first.successorId,2,'unified-remove-a','one'),ar=reviewRecurringUnifiedDeletionV1(third.room,a,actor);assert.equal(ar.mode,'middle');
  const aw={...a,mode:ar.mode,confirmation:ar.confirmation},saved=planRoomRecurringUnifiedDeletionV1(third.room,aw,actor);assert.equal(saved.action,'commit');
  const b=deletion(second.successorId,saved.room.shared.tasks[second.successorId].revision,'unified-remove-b','one'),br=reviewRecurringUnifiedDeletionV1(saved.room,b,actor);assert.equal(br.mode,'repeated-middle');assert.deepEqual(br.targets.map(row=>row.id),[second.successorId]);
  const bw={...b,mode:br.mode,confirmation:br.confirmation},next=planRoomRecurringUnifiedDeletionV1(saved.room,bw,{...actor,now:actor.now+1});assert.equal(next.action,'commit');
  assert.equal(planRoomRecurringUnifiedDeletionV1(next.room,aw,actor).action,'replayed');
  assert.equal(planRoomRecurringUnifiedDeletionV1(next.room,bw,actor).action,'replayed');
  assert.equal(planRoomRecurringUnifiedDeletionV1(next.room,{...aw,confirmation:'b'.repeat(64)},actor).action,'deny');
  assert.equal(next.room.shared.tasks[root.taskKey].nextRecurringTaskId,third.successorId);
});

import {planRoomRecurringTaskCreationUnifiedV1,planRoomRecurringTaskStatusUnifiedV1} from '../security/staged-task-lifecycle.mjs';

test('common creation/status path creates one series and generates only one next task per completion',()=>{
  const created=planRoomRecurringTaskCreationUnifiedV1(fixture(),create,trusted);assert.equal(created.action,'commit');
  const root=created.taskKey,cmd={kind:'recurring-status',taskKey:root,expectedRevision:1,requestId:'unified-complete',status:'完了',completedMemo:'Done'};
  const saved=planRoomRecurringTaskStatusUnifiedV1(created.room,cmd,trusted);assert.equal(saved.action,'commit');assert.equal(saved.successorDate,'2027-01-25');
  const child=saved.successorId;assert.equal(saved.room.shared.tasks[child].recurrenceRule.occurrenceDate,'2027-01-25');assert.equal(saved.room.shared.tasks[child].dueDate,'2027-01-27');
  assert.equal(planRoomRecurringTaskCreationUnifiedV1(saved.room,create,trusted).action,'replayed');
  const replay=planRoomRecurringTaskStatusUnifiedV1(saved.room,cmd,trusted);assert.equal(replay.action,'replayed');assert.equal(replay.successorId,child);assert.equal(Object.hasOwn(replay,'room'),false);
  const reopen={...cmd,requestId:'unified-reopen',expectedRevision:2,status:'未着手',completedMemo:''};
  const reopened=planRoomRecurringTaskStatusUnifiedV1(saved.room,reopen,{...trusted,now:trusted.now+1});assert.equal(reopened.action,'commit');assert.equal(reopened.successorId,'');
  const again=planRoomRecurringTaskStatusUnifiedV1(reopened.room,{...cmd,requestId:'unified-recomplete',expectedRevision:3},{...trusted,now:trusted.now+2});
  assert.equal(again.action,'commit');assert.equal(again.successorId,'');assert.deepEqual(Object.keys(again.room.shared.tasks).sort(),[root,child].sort());
  assert.equal(planRoomRecurringTaskStatusUnifiedV1(created.room,{...cmd,mode:'original'},trusted).action,'deny');
  assert.equal(planRoomRecurringTaskStatusUnifiedV1(created.room,cmd,{...trusted,uid:'bob'}).action,'deny');
});

test('common status path continues a surviving rootless head without restoring the deleted root',()=>{
  const root=setup(),actor={...trusted,now:Date.parse('2027-01-10T12:00:00Z')},cmd=deletion(root.taskKey,1,'unified-root-status','one');
  const review=reviewRecurringUnifiedDeletionV1(root.room,cmd,actor);assert.equal(review.mode,'root');
  const removed=planRoomRecurringUnifiedDeletionV1(root.room,{...cmd,mode:review.mode,confirmation:review.confirmation},actor);assert.equal(removed.action,'commit');
  const head=removed.successorId,done={kind:'recurring-status',taskKey:head,expectedRevision:1,requestId:'unified-finish-head',status:'完了',completedMemo:''};
  const later={...actor,now:Date.parse('2027-01-26T12:00:00Z')},saved=planRoomRecurringTaskStatusUnifiedV1(removed.room,done,later);
  assert.equal(saved.action,'commit');assert.equal(saved.successorDate,'2027-02-25');
  assert.equal(Object.hasOwn(saved.room.shared.tasks,root.taskKey),false);assert.equal(planRoomRecurringTaskCreationUnifiedV1(saved.room,create,later).action,'deny');
  assert.equal(planRoomRecurringTaskStatusUnifiedV1(saved.room,done,later).action,'replayed');
});

test('common status path respects stopped suffix and does not revive removed successors',()=>{
  const root=setup(),first=complete(root.room,root.taskKey,1,'finish-a');
  const actor={...trusted,now:Date.parse('2027-01-26T12:00:00Z')},cmd=deletion(first.successorId,1,'unified-stop-status','following');
  const preview=reviewRecurringUnifiedDeletionV1(first.room,cmd,actor);assert.equal(preview.mode,'stop');
  const stopped=planRoomRecurringUnifiedDeletionV1(first.room,{...cmd,mode:preview.mode,confirmation:preview.confirmation},actor);assert.equal(stopped.action,'commit');
  const row=stopped.room.shared.tasks[root.taskKey],reopen={kind:'recurring-status',taskKey:root.taskKey,expectedRevision:row.revision,requestId:'unified-reopen-stop',status:'未着手',completedMemo:''};
  const opened=planRoomRecurringTaskStatusUnifiedV1(stopped.room,reopen,{...actor,now:actor.now+1});assert.equal(opened.action,'commit');
  const done={...reopen,expectedRevision:opened.revision,requestId:'unified-finish-stop',status:'完了'};
  const saved=planRoomRecurringTaskStatusUnifiedV1(opened.room,done,{...actor,now:actor.now+2});assert.equal(saved.action,'commit');assert.equal(saved.successorId,'');
  assert.deepEqual(Object.keys(saved.room.shared.tasks),[root.taskKey]);assert.equal(planRoomRecurringTaskCreationUnifiedV1(saved.room,create,actor).action,'replayed');
  const damaged=structuredClone(saved.room);delete damaged.operations.recurringStoppedSuffixV1;
  assert.equal(planRoomRecurringTaskStatusUnifiedV1(damaged,done,actor).action,'deny');
  assert.equal(planRoomRecurringTaskCreationUnifiedV1(damaged,create,actor).action,'deny');
});
