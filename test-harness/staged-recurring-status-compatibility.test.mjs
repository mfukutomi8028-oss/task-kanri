import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isReviewableTaskStatusRecord,
  isRecurringTaskStatusRecord,
  projectStagedTaskRecurrencePolicy
} from '../security/staged-recurrence-guard.mjs';
import {buildStagedTaskStatusRow} from '../security/staged-task-status-change.mjs';
import {reviewStagedSharedStatusRetirement} from '../security/staged-shared-status-review.mjs';
import {planStagedSharedStatusRetirement} from '../security/staged-shared-status-write.mjs';
import {planStagedTaskLifecycle,projectStagedTaskLifecycleStatus} from '../security/staged-task-lifecycle.mjs';
import {stagedTaskDefaultStatuses} from '../security/staged-status-settings-contract.mjs';
import {taskTransitionOptions,canSelectTaskTransition,validTaskStatusFields} from './staged-auth-ui-v580/formal-task-status-label.mjs';

const done=stagedTaskDefaultStatuses.at(-1),open=stagedTaskDefaultStatuses[0],working=stagedTaskDefaultStatuses.find(value=>value!==done&&value!==open);
const old='Waiting A',target='Review A',replacement='Other A',now=1796428800000;
const rootId='series-a',childId='rec-series-a-2026-12-02',skippedId='rec-series-a-2026-12-02';
const rule=(seriesId,occurrenceDate='',generatedCount=1,anchorDate='2026-12-01')=>({
 interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate,occurrenceDate,seriesId,
 endMode:'count',count:4,endDate:'',generatedCount,selectedDates:[]
});
const task=(id,{status=old,revision=1,recurrence='daily',recurrenceRule=rule(rootId),parent='',next='',dueDate='2026-12-01'}={})=>({
 id,title:'Synthetic recurring task',description:'Keep',status,priority:'中',assignee:'Alice',category:'業務',
 recurrence,recurrenceRule,recurringParentId:parent,nextRecurringTaskId:next,dueDate,dueTime:'',
 revision,completedAt:0,completedMemo:'',knowledgeId:'',operationId:id,
 history:[{text:'Prior history'}],comments:[],updatedAt:now-100,createdAt:now-100
});
function chain(){
 const root=task(rootId,{next:childId,recurrenceRule:rule(rootId,'',1)});
 const child=task(childId,{revision:2,parent:rootId,dueDate:'2026-12-02',recurrenceRule:rule(rootId,'2026-12-02',1)});
 return {[rootId]:root,[childId]:child};
}
function roomWith(tasks){
 const baseline=[old,replacement,done];
 return {
  access:{members:{alice:'editor',bob:'viewer'}},
  internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},
  personal:{alice:{statusSettings:{ownerUid:'alice',statuses:baseline}},bob:{statusSettings:{ownerUid:'bob',statuses:[old,done]}}},
  shared:{tasks,knowledge:{},schedules:{},taskStarts:{}},
  operations:{personalStatusSettingsWrites:{},personalStatusSettingsTombstones:{},taskLifecycleWrites:{},taskLifecycleTombstones:{},knowledgeWrites:{},knowledgeTombstones:{},taskKnowledgeArchives:{}}
 };
}
const actor={uid:'alice',roomId:'room-a',now};
const command={kind:'rename-shared',requestId:'renameRecurringA',baseline:[old,replacement,done],status:old,nextStatus:target};

test('nonrecurring rows retain the existing reviewed status path',()=>{
 const row=task('ordinary-a',{recurrence:'none',recurrenceRule:{seriesId:'',anchorDate:'',occurrenceDate:'',endDate:'',generatedCount:0,endMode:'count',selectedDates:[]}});
 assert.equal(isReviewableTaskStatusRecord(row,'ordinary-a',{ 'ordinary-a':row }),true);
 assert.equal(isRecurringTaskStatusRecord(row,'ordinary-a',{ 'ordinary-a':row }),false);
 assert.equal(projectStagedTaskRecurrencePolicy(row,'ordinary-a',{ 'ordinary-a':row }),'ordinary');
});
test('active root and generated child are one valid status-preserving recurrence series',()=>{
 const tasks=chain();
 for(const [id,row] of Object.entries(tasks)){
  assert.equal(isReviewableTaskStatusRecord(row,id,tasks),true);
  assert.equal(isRecurringTaskStatusRecord(row,id,tasks),true);
  assert.equal(projectStagedTaskRecurrencePolicy(row,id,tasks),'recurring');
 }
});
test('a deleted root remains reviewable when the generated child retains its stable series and parent reference',()=>{
 const child=task(childId,{parent:rootId,recurrenceRule:rule(rootId,'2026-12-02',1)});
 const tasks={[childId]:child};
 assert.equal(isReviewableTaskStatusRecord(child,childId,tasks),true);
});
test('a skipped occurrence keeps a valid gap between the previous and next generated child',()=>{
 const nextId='rec-series-a-2026-12-03';
 const previous=task(rootId,{next:skippedId,recurrenceRule:rule(rootId,'',1)});
 const next=task(nextId,{parent:skippedId,revision:3,dueDate:'2026-12-03',recurrenceRule:rule(rootId,'2026-12-03',2)});
 const tasks={[rootId]:previous,[nextId]:next};
 assert.equal(isReviewableTaskStatusRecord(previous,rootId,tasks),true);
 assert.equal(isReviewableTaskStatusRecord(next,nextId,tasks),true);
});
test('a fully disabled but still linked historical series remains status-reviewable',()=>{
 const dormant={seriesId:'',anchorDate:'',occurrenceDate:'',endMode:'count',count:4,endDate:'',generatedCount:0,selectedDates:[]};
 const root=task(rootId,{recurrence:'none',next:childId,recurrenceRule:dormant});
 const child=task(childId,{recurrence:'none',parent:rootId,recurrenceRule:dormant,dueDate:'2026-12-02'});
 const tasks={[rootId]:root,[childId]:child};
 assert.equal(isReviewableTaskStatusRecord(root,rootId,tasks),true);
 assert.equal(isReviewableTaskStatusRecord(child,childId,tasks),true);
 assert.equal(isRecurringTaskStatusRecord(root,rootId,tasks),true);
});
test('a following-deleted child may leave a dangling next pointer without mutating the remaining series',()=>{
 const previous=task(rootId,{next:childId,recurrenceRule:rule(rootId,'',1)});
 const tasks={[rootId]:previous};
 assert.equal(isReviewableTaskStatusRecord(previous,rootId,tasks),true);
});
test('a cadence change starts a new series ID but preserves the linked chain',()=>{
 const nextRule=rule(childId,'2026-12-02',1,'2026-12-02');
 const root=task(rootId,{next:childId,recurrenceRule:rule(rootId,'',1)});
 const child=task(childId,{parent:rootId,revision:2,recurrence:'weekly',recurrenceRule:nextRule,dueDate:'2026-12-02'});
 const tasks={[rootId]:root,[childId]:child};
 assert.equal(isReviewableTaskStatusRecord(root,rootId,tasks),true);
 assert.equal(isReviewableTaskStatusRecord(child,childId,tasks),true);
});
test('mismatched live parent/child pointers, cycles and duplicate series dates are rejected',()=>{
 const mismatch=chain();mismatch[childId]={...mismatch[childId],recurringParentId:'other-parent'};
 assert.equal(isReviewableTaskStatusRecord(mismatch[rootId],rootId,mismatch),false);
 const cyclic={
  a:task('a',{next:'b',parent:'b',recurrenceRule:rule('a','2026-12-01',1)}),
  b:task('b',{next:'a',parent:'a',recurrenceRule:rule('a','2026-12-02',2)})
 };
 assert.equal(isReviewableTaskStatusRecord(cyclic.a,'a',cyclic),false);
 const duplicate={
  a:task('a',{next:'b',recurrenceRule:rule('a','2026-12-02',1)}),
  b:task('b',{parent:'a',recurrenceRule:rule('a','2026-12-02',1)})
 };
 assert.equal(isReviewableTaskStatusRecord(duplicate.a,'a',duplicate),false);
});
test('unknown recurrence fields, invalid dates, invalid links and orphaned series metadata are rejected',()=>{
 const unknown=chain();unknown[rootId]={...unknown[rootId],recurrenceRule:{...unknown[rootId].recurrenceRule,unexpected:'data'}};
 assert.equal(isReviewableTaskStatusRecord(unknown[rootId],rootId,unknown),false);
 const invalidDate=chain();invalidDate[childId]={...invalidDate[childId],recurrenceRule:{...invalidDate[childId].recurrenceRule,occurrenceDate:'2026-02-31'}};
 assert.equal(isReviewableTaskStatusRecord(invalidDate[rootId],rootId,invalidDate),false);
 const invalidLink=chain();invalidLink[rootId]={...invalidLink[rootId],nextRecurringTaskId:42};
 assert.equal(isReviewableTaskStatusRecord(invalidLink[rootId],rootId,invalidLink),false);
 const orphan=task('orphan',{recurrence:'none',recurrenceRule:{seriesId:'missing-series'}});
 assert.equal(isReviewableTaskStatusRecord(orphan,'orphan',{orphan}),false);
});
test('the ordinary row builder preserves recurrence rules and both link directions exactly',()=>{
 const tasks=chain(),before=tasks[rootId];
 const after=buildStagedTaskStatusRow(before,{taskKey:rootId,expectedRevision:before.revision,status:target,completedMemo:'',uid:'alice',requestId:'statusRecurringA',author:'Alice',now});
 assert.ok(after);assert.equal(after.status,target);assert.equal(after.revision,before.revision+1);
 assert.deepEqual(after.recurrenceRule,before.recurrenceRule);
 assert.equal(after.nextRecurringTaskId,before.nextRecurringTaskId);
 assert.equal(after.recurringParentId,before.recurringParentId);
 assert.equal(after.completedAt,0);assert.equal(after.completedMemo,'');
});
test('shared status rename reviews and commits every affected occurrence without changing recurrence metadata',()=>{
 const room=roomWith(chain()),review=reviewStagedSharedStatusRetirement(room,command,actor);
 assert.equal(review.status,'ready');assert.equal(review.count,2);
 const plan=planStagedSharedStatusRetirement(room,{...command,confirmation:review.confirmation},actor);
 assert.equal(plan.action,'commit');
 for(const id of [rootId,childId]){
  const before=room.shared.tasks[id],after=plan.room.shared.tasks[id];
  assert.equal(after.status,target);assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.recurrenceRule,before.recurrenceRule);
  assert.equal(after.recurringParentId,before.recurringParentId);
  assert.equal(after.nextRecurringTaskId,before.nextRecurringTaskId);
  assert.deepEqual(after.comments,before.comments);
 }
 assert.deepEqual(plan.room.shared.tasks[rootId].nextRecurringTaskId,childId);
 assert.deepEqual(plan.room.shared.tasks[childId].recurringParentId,rootId);
});
test('a changed recurrence link or counter after review invalidates the whole-room confirmation',()=>{
 const room=roomWith(chain()),review=reviewStagedSharedStatusRetirement(room,command,actor);
 assert.equal(review.status,'ready');
 const changed=structuredClone(room);changed.shared.tasks[childId].recurrenceRule.generatedCount++;
 const plan=planStagedSharedStatusRetirement(changed,{...command,confirmation:review.confirmation},actor);
 assert.equal(plan.action,'deny');
});
test('shared status deletion explicitly replaces recurring occurrences and retains their series metadata',()=>{
 const room=roomWith(chain());
 const intent={kind:'delete-shared',requestId:'deleteRecurringA',baseline:[old,replacement,done],status:old,replacementStatus:replacement};
 const review=reviewStagedSharedStatusRetirement(room,intent,actor);
 assert.equal(review.status,'ready');assert.equal(review.count,2);
 const plan=planStagedSharedStatusRetirement(room,{...intent,confirmation:review.confirmation},actor);
 assert.equal(plan.action,'commit');
 for(const id of [rootId,childId]){
  const before=room.shared.tasks[id],after=plan.room.shared.tasks[id];
  assert.equal(after.status,replacement);
  assert.deepEqual(after.recurrenceRule,before.recurrenceRule);
  assert.equal(after.recurringParentId,before.recurringParentId);
  assert.equal(after.nextRecurringTaskId,before.nextRecurringTaskId);
 }
});
test('individual recurring status changes preserve the series but completion stays blocked pending an atomic next-child planner',()=>{
 const room=roomWith(chain()),before=room.shared.tasks[rootId];
 const allowed=planStagedTaskLifecycle(room,{kind:'status',requestId:'recurringStatusA',taskKey:rootId,expectedRevision:before.revision,status:working,completedMemo:''},actor);
 assert.equal(allowed.action,'commit');assert.equal(allowed.room.shared.tasks[rootId].status,working);
 assert.deepEqual(allowed.room.shared.tasks[rootId].recurrenceRule,before.recurrenceRule);
 const completed=planStagedTaskLifecycle(room,{kind:'status',requestId:'recurringCompleteA',taskKey:rootId,expectedRevision:before.revision,status:done,completedMemo:''},actor);
 assert.deepEqual(completed,{action:'deny',reason:'recurrence-completion-requires-series-transaction'});
});
test('ordinary nonrecurring tasks retain the existing completion path',()=>{
 const dormant={seriesId:'',anchorDate:'',occurrenceDate:'',endDate:'',generatedCount:0,endMode:'count',selectedDates:[]};
 const ordinary=task('ordinary-a',{recurrence:'none',recurrenceRule:dormant});
 const room=roomWith({'ordinary-a':ordinary});
 const result=planStagedTaskLifecycle(room,{kind:'status',requestId:'ordinaryCompleteA',taskKey:'ordinary-a',expectedRevision:1,status:done,completedMemo:'Finished'},actor);
 assert.equal(result.action,'commit');
 assert.equal(result.room.shared.tasks['ordinary-a'].completedAt,now);
 assert.equal(result.room.shared.tasks['ordinary-a'].completedMemo,'Finished');
});
test('formal status projection exposes a completion block without leaking recurrence IDs',()=>{
 const tasks=chain(),root=tasks[rootId];
 const policy=projectStagedTaskRecurrencePolicy(root,rootId,tasks);
 assert.equal(policy,'recurring');
 assert.equal(projectStagedTaskLifecycleStatus(root,rootId,tasks,{includeCustom:true}),old);
 const options=taskTransitionOptions({lifecycleStatus:open,recurrenceCompletionBlocked:true},[old,replacement,done]);
 assert.equal(options.includes(done),false);
 assert.equal(canSelectTaskTransition({lifecycleStatus:open,recurrenceCompletionBlocked:true},done,[old,replacement,done]),false);
 assert.equal(validTaskStatusFields({lifecycleStatus:open,recurrenceCompletionBlocked:true}),true);
 assert.equal(validTaskStatusFields({lifecycleStatus:open,recurrenceCompletionBlocked:'yes'}),false);
 assert.equal(policy,'recurring');
});
