import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const {planStagedTaskLifecycle:plan,validStagedTaskLifecycleIntent:valid}=await import('../security/staged-task-lifecycle.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const now=1796263200000,actor={uid:'alice',roomId:'room-a',now};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const taskKey='formalTask_'+digest(['alice','createA']);
const create={kind:'create',requestId:'createA',title:' New task ',description:' Details '};
const status={kind:'status',requestId:'statusA',taskKey,expectedRevision:1,status:'完了',completedMemo:' Done '};
const remove={kind:'delete',requestId:'deleteA',taskKey,expectedRevision:2};
const room=()=>({access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}}},shared:{tasks:{legacy:{id:'legacy',title:'Existing',description:'Keep',status:'対応中',recurrence:'none',revision:1}},schedules:{s1:{title:'Schedule',relatedTaskId:'legacy'}},knowledge:{k1:{title:'Knowledge',taskId:'legacy'}},taskStarts:{legacy:{date:'2026-12-03'}}},personal:{bob:{todos:{todo:{ownerUid:'bob',text:'Private'}}}},operations:{unrelated:{a:true}},extension:{keep:true}});
function apply(state,intent,context=actor){assert.equal(typeof plan,'function','lifecycle planner missing');return plan(state,intent,context);}
function commit(state,intent,context=actor){const original=structuredClone(state),result=apply(state,intent,context);assert.equal(result.action,'commit',result.reason);assert.deepEqual(state,original);return result;}
function created(){return commit(room(),create).room;}
function denied(state,intent,reason,context=actor){const original=structuredClone(state);assert.deepEqual(apply(state,intent,context),{action:'deny',reason});assert.deepEqual(state,original);}
test('create assigns server-derived key, default status and trusted history, preserves unrelated room state',()=>{
 const before=room(),result=commit(before,create),item=result.room.shared.tasks[taskKey];assert.equal(result.taskKey,taskKey);assert.equal(result.revision,1);assert.equal(item.id,taskKey);assert.equal(item.title,'New task');assert.equal(item.description,'Details');assert.equal(item.status,'未着手');assert.equal(item.recurrence,'none');assert.equal(item.createdBy,'Alice');assert.equal(item.createdAt,now);assert.equal(item.completedAt,0);assert.equal(item.history.length,1);assert.equal(item.history[0].author,'Alice');assert.deepEqual(result.room.shared.tasks.legacy,before.shared.tasks.legacy);for(const k of ['schedules','knowledge','taskStarts'])assert.deepEqual(result.room.shared[k],before.shared[k]);for(const k of ['personal','access','internal','extension'])assert.deepEqual(result.room[k],before[k]);assert.deepEqual(result.room.operations.unrelated,before.operations.unrelated);
});
test('intent is exact, bounded and contains no caller-provided identity or generated key',()=>{
 assert.equal(typeof valid,'function');for(const intent of [create,status,remove])assert.equal(valid(intent),true);
 for(const intent of [{...create,uid:'bob'},{...create,taskKey:'foreign'},{...create,title:' '},{...create,description:'x'.repeat(2001)},{...create,requestId:'__proto__'},{...status,expectedRevision:Number.MAX_SAFE_INTEGER},{...status,status:'任意'},{...status,taskKey:'../bad'},{...status,status:'対応中',completedMemo:'must not silently discard'},{...remove,expectedRevision:1.2},{...remove,kind:'restore'},{...remove,roomId:'foreign'}])assert.equal(valid(intent),false,JSON.stringify(intent).slice(0,100));
});
test('viewer, unknown member, persisted suspension and unapproved user cannot create or replay',()=>{
 const state=created();for(const [uid,modify] of [['bob',()=>{}],['unknown',()=>{}],['alice',s=>{s.internal.identities.alice.approved=false;}],['alice',s=>{s.internal.identities.alice.suspendedAt=0;}],['alice',s=>{s.internal.identities.alice.suspendedByUid='admin';}]]){const s=structuredClone(state);modify(s);denied(s,create,'not-authorized',{...actor,uid});}
});
test('completion and reopening preserve existing fields/history and update revision with trusted actor',()=>{
 const state=created();state.shared.tasks[taskKey].unknown={keep:'unchanged'};const original=structuredClone(state.shared.tasks[taskKey]);const result=commit(state,status);const item=result.room.shared.tasks[taskKey];assert.equal(item.status,'完了');assert.equal(item.completedAt,now);assert.equal(item.completedMemo,'Done');assert.equal(item.revision,2);assert.deepEqual(item.unknown,original.unknown);assert.deepEqual(item.history.slice(0,-1),original.history);assert.equal(item.history.at(-1).author,'Alice');assert.equal(item.updatedBy,'Alice');const reopened=commit(result.room,{...status,requestId:'reopenA',expectedRevision:2,status:'対応中',completedMemo:''},{...actor,now:now+10});const next=reopened.room.shared.tasks[taskKey];assert.equal(next.completedAt,0);assert.equal(next.completedMemo,'');assert.equal(next.status,'対応中');assert.equal(next.revision,3);assert.deepEqual(next.history.slice(0,-1),item.history);
});
test('recurring or unreviewed tasks, stale revisions and no-op status commands are rejected',()=>{
 for(const patch of [{recurrence:'monthly'},{recurringParentId:'parent'},{nextRecurringTaskId:'child'},{status:'完 了'},{history:{one:'legacy'}},{revision:2}]){const state=created();Object.assign(state.shared.tasks[taskKey],patch);denied(state,status,patch.revision?'stale-or-missing-task':'unreviewed-task');}
 const state=created();denied(state,{...status,status:'未着手',completedMemo:''},'no-change');
});
test('delete uses a tombstone and historical replay does not recreate an edited or deleted task',()=>{
 const one=created(),two=commit(one,status).room,three=commit(two,remove).room;
 assert.equal(Object.hasOwn(three.shared.tasks,taskKey),false);assert.equal(three.operations.taskLifecycleTombstones[taskKey],3);
 for(const [command,revision] of [[create,1],[status,2],[remove,3]]){const snapshot=structuredClone(three),result=apply(three,command);assert.equal(result.action,'replayed');assert.equal(result.taskKey,taskKey);assert.equal(result.revision,revision);assert.deepEqual(three,snapshot);assert.equal(Object.hasOwn(three.shared.tasks,taskKey),false);}
 denied(three,{...create,title:'Different'},'request-id-reused');denied(three,{...remove,requestId:'deleteAgain'},'deleted-id');
});
test('deletion refuses existing legacy, linked, referenced, or unreviewed tasks instead of cascading',()=>{
 const legacy=room();denied(legacy,{...remove,taskKey:'legacy',expectedRevision:1},'unreviewed-task');
 for(const add of [s=>{s.shared.schedules.s2={relatedTaskId:taskKey};},s=>{s.shared.knowledge.k2={taskId:taskKey};},s=>{s.shared.taskStarts[taskKey]={date:''};},s=>{s.personal.bob.reminders={[taskKey]:{at:now}};},s=>{s.personal.bob.inbox={notice:{taskId:taskKey}};},s=>{s.shared.tasks.legacy.nextRecurringTaskId=taskKey;},s=>{s.shared.tasks[taskKey].knowledgeId='k2';},s=>{s.internal.messageLinks={message:{recordId:taskKey}};}]){const s=commit(created(),status).room;add(s);denied(s,remove,'dependent-task');}
});
test('different approved editor may operate a shared task, but request IDs remain scoped by actor',()=>{
 const s=created(),admin={...actor,uid:'admin'};const result=commit(s,{...create,requestId:'createA'},admin);assert.notEqual(result.taskKey,taskKey);assert.equal(result.room.shared.tasks[result.taskKey].createdBy,'Admin');const updated=commit(result.room,status,admin);assert.equal(updated.room.shared.tasks[taskKey].updatedBy,'Admin');assert.equal(apply(updated.room,status,admin).action,'replayed');denied(updated.room,status,'stale-or-missing-task');
});
test('corrupt operation state or colliding task ID fails without overwriting',()=>{
 const s=room();s.shared.tasks[taskKey]={title:'Collision'};denied(s,create,'record-conflict');const bad=room();bad.operations.taskLifecycleWrites=[];denied(bad,create,'room-unavailable');const replay=created();replay.operations.taskLifecycleWrites.alice.createA.digest='wrong';denied(replay,create,'request-id-reused');
});

test('ordinary custom status changes use the current owned list and preserve lifecycle receipts',()=>{
 const state=created();
 state.personal.alice={statusSettings:{ownerUid:'alice',statuses:['Waiting A','\u5b8c\u4e86']}};
 state.personal.bob.statusSettings={ownerUid:'bob',statuses:['Waiting B','\u5b8c\u4e86']};
 state.internal.meta={statuses:['Global only','\u5b8c\u4e86']};
 const original=structuredClone(state),command={...status,requestId:'customA',status:'Waiting A',completedMemo:''};
 assert.equal(valid(command),true);
 for(const target of ['Unknown','Waiting B','Global only','waiting a'])denied(state,{...command,status:target},'unreviewed-status');
 denied(state,{...command,status:'\u5b8c \u4e86'},'invalid-intent');
 denied(state,{...command,completedMemo:'Not a completion'},'invalid-intent');
 denied(state,command,'not-authorized',{...actor,uid:'bob'});
 const opened=commit(state,command),row=opened.room.shared.tasks[taskKey];
 assert.equal(row.status,'Waiting A');assert.equal(row.revision,2);assert.equal(row.completedAt,0);assert.equal(row.completedMemo,'');
 assert.deepEqual(row.history.slice(0,-1),original.shared.tasks[taskKey].history);
 assert.equal(row.history.at(-1).author,'Alice');
 assert.deepEqual(opened.room.personal,state.personal);assert.deepEqual(opened.room.shared.schedules,state.shared.schedules);
 const finish={...status,requestId:'finishCustomA',expectedRevision:2};
 const finished=commit(opened.room,finish,{...actor,now:now+10}),completed=finished.room.shared.tasks[taskKey];
 assert.equal(completed.status,'\u5b8c\u4e86');assert.equal(completed.completedAt,now+10);assert.equal(completed.completedMemo,'Done');
 const reopen={...command,requestId:'reopenCustomA',expectedRevision:3};
 const reopened=commit(finished.room,reopen,{...actor,now:now+20}),latest=reopened.room.shared.tasks[taskKey];
 assert.equal(latest.status,'Waiting A');assert.equal(latest.completedAt,0);assert.equal(latest.completedMemo,'');assert.equal(latest.revision,4);
 assert.deepEqual(latest.history.slice(0,-2),row.history);
 const changed=structuredClone(reopened.room);delete changed.personal.alice.statusSettings;
 assert.deepEqual(apply(changed,reopen),{action:'replayed',taskKey,revision:4});
 denied(changed,{...command,requestId:'freshCustom',expectedRevision:4,status:'Waiting B'},'unreviewed-status');
 denied(changed,{...command,requestId:'staleCustom',expectedRevision:1},'stale-or-missing-task');
 denied(changed,{...reopen,status:'Waiting B'},'request-id-reused');
 assert.deepEqual(state,original);
});
test('a shared canonical custom source is completable by another editor without borrowing private settings',()=>{
 const state=created();state.shared.tasks[taskKey].status='Waiting B';
 const next=commit(state,status,{...actor,uid:'admin'}).room.shared.tasks[taskKey];
 assert.equal(next.status,'\u5b8c\u4e86');assert.equal(next.updatedBy,'Admin');assert.equal(next.completedAt,now);
});
test('custom status writes retain recurrence, revision and historical activity fences',()=>{
 const command={...status,status:'Waiting A',completedMemo:''};
 for(const patch of [{recurrence:'monthly'},{recurringParentId:'other'},{nextRecurringTaskId:'other'},{history:{old:'legacy'}},{comments:{old:'legacy'}}]){
  const state=created();state.personal.alice={statusSettings:{ownerUid:'alice',statuses:['Waiting A','\u5b8c\u4e86']}};
  Object.assign(state.shared.tasks[taskKey],patch);denied(state,command,'unreviewed-task');
 }
 for(const patch of [{recurringParentId:taskKey},{nextRecurringTaskId:taskKey},{recurrenceRule:{seriesId:taskKey}}]){
  const state=created();state.personal.alice={statusSettings:{ownerUid:'alice',statuses:['Waiting A','\u5b8c\u4e86']}};
  Object.assign(state.shared.tasks.legacy,patch);denied(state,command,'unreviewed-task');
 }
 for(const patch of [{completedAt:now},{completedMemo:'Inconsistent legacy completion'}]){
  const state=created();Object.assign(state.shared.tasks[taskKey],{status:'Waiting A',...patch});
  denied(state,status,'unreviewed-task');
 }
});
