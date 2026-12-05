import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSyntheticLosslessDraftV582,verifySyntheticPersistedRoundTripV582} from '../security/classic-lossless-schema-v576.mjs';
import {syntheticRoomV582,syntheticUidMapV582,syntheticEmulatorOptionsV582,syntheticCurrentSchemaRoomV582,syntheticOrdinaryRuleV582 as ordinaryRule,syntheticOrdinaryMutationRoomV582 as ordinarySource} from './synthetic-room-v582.mjs';
import {planPersonalTodoWrite,orderedActivePersonalTodos} from '../security/staged-personal-todo-write.mjs';
import {planRoomTodoPromotionV570} from '../security/room-atomic-promotion.mjs';
import {planRoomTaskEditV578} from '../security/staged-task-edit-contract-v577.mjs';
import {planStagedTaskLifecycle,projectStagedTaskLifecycleStatus} from '../security/staged-task-lifecycle.mjs';
import {planStagedScheduleWrite,projectStagedScheduleEditor} from '../security/staged-schedule-write.mjs';
import {planStagedKnowledgeLifecycle,projectStagedKnowledgeEditor} from '../security/staged-knowledge-lifecycle.mjs';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';

const source=syntheticRoomV582,map=syntheticUidMapV582,options=syntheticEmulatorOptionsV582;
const now=1796263200000,roomId=options().targetRoomId;
const actor={uid:'uidA',roomId,now};
function demo(fn){const old=process.env.FIREBASE_DATABASE_EMULATOR_HOST;process.env.FIREBASE_DATABASE_EMULATOR_HOST='127.0.0.1:9001';try{return fn();}finally{if(old===undefined)delete process.env.FIREBASE_DATABASE_EMULATOR_HOST;else process.env.FIREBASE_DATABASE_EMULATOR_HOST=old;}}
const prepare=(r=source(),m=map())=>demo(()=>prepareSyntheticLosslessDraftV582(r,m,options()));
const verify=(r,p)=>demo(()=>verifySyntheticPersistedRoundTripV582(r,map(),p,r,options()));
function authorized(draft){const r=structuredClone(draft);r.access={members:{uidA:'editor',uidB:'viewer'}};r.internal.identities={uidA:{approved:true,displayName:'\u8077\u54e1A'},uidB:{approved:true,displayName:'\u8077\u54e1B'}};return r;}
function fixture(r=source()){const result=prepare(r);assert.equal(result.report.reason,'emulator-projection-only');return authorized(result.draft);}
const update={kind:'update',requestId:'editImportedTodo',todoId:'todoA',expectedRevision:0,text:'Revised imported ToDo',memo:'Revised memo',completed:false};
function commit(r,i,who=actor){const p=planPersonalTodoWrite(r,i,who);assert.equal(p.action,'commit',p.reason);return p.room;}
async function readBoard(room,uid='uidA'){
 const origin='http://127.0.0.1:54321';const scope={uid,roomId,role:room.access.members[uid],displayName:room.internal.identities[uid].displayName,canWriteShared:uid==='uidA'};
 const response=await dispatchFormalPreviewRequest({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic-token',hasBody:false},{now:()=>now,inspect:async()=>({status:'bound',session:scope}),readCollection:async path=>{assert.ok(path.startsWith('roomsV2/'+roomId+'/'));return path.split('/').slice(2).reduce((v,k)=>v?.[k],room)??null;}});
 return {code:response.code,body:JSON.parse(response.body)};
}

test('synthetic projection binds ToDo UID without changing any original field or manufacturing receipts',()=>{
 const r=source(),before=structuredClone(r),p=prepare(r);assert.equal(p.report.reason,'emulator-projection-only');
 assert.deepEqual(p.draft.personal.uidA.todos.todoA,{...r.todos.todoA,ownerUid:'uidA'});
 assert.deepEqual(p.draft.personal.uidB.todos.todoB,{...r.todos.todoB,ownerUid:'uidB'});
 assert.equal(Object.hasOwn(p.draft,'operations'),false);assert.equal(Object.hasOwn(p.draft,'access'),false);assert.deepEqual(r,before);
 assert.equal(verify(r,p.draft).persistedRoundTripVerified,true);
});
test('migrated ToDo can be edited at revision zero, replayed and deleted by its approved owner only',()=>{
 const r=source();r.todos.todoA.extension={preserve:'original'};const room=fixture(r),before=structuredClone(room);
 assert.equal(planPersonalTodoWrite(room,update,{...actor,uid:'uidB'}).action,'deny');
 assert.equal(planPersonalTodoWrite(room,update,{...actor,uid:'unapproved'}).action,'deny');
 const next=commit(room,update),saved=next.personal.uidA.todos.todoA;
 assert.equal(saved.revision,1);assert.equal(saved.ownerUid,'uidA');assert.equal(saved.owner,r.todos.todoA.owner);assert.deepEqual(saved.extension,r.todos.todoA.extension);assert.equal(saved.order,r.todos.todoA.order);assert.equal(saved.createdAt,r.todos.todoA.createdAt);
 assert.deepEqual(planPersonalTodoWrite(next,update,actor),{action:'replayed',todoId:'todoA',revision:1});assert.deepEqual(next.personal.uidB,room.personal.uidB);assert.deepEqual(room,before);
 const deletion={kind:'delete',requestId:'deleteImportedTodo',todoId:'todoA',expectedRevision:1};const removed=commit(next,deletion);
 assert.equal(Object.hasOwn(removed.personal.uidA.todos,'todoA'),false);assert.equal(removed.operations.personalTodoTombstones.uidA.todoA,2);
 assert.deepEqual(planPersonalTodoWrite(removed,deletion,actor),{action:'replayed',todoId:'todoA',revision:2});assert.deepEqual(planPersonalTodoWrite(removed,update,actor),{action:'replayed',todoId:'todoA',revision:1});
 assert.equal(planPersonalTodoWrite(removed,{...update,requestId:'newEdit',expectedRevision:2},actor).action,'deny');
});
test('new ToDo creation and active ordering remain usable after migration; completed date is not invented',()=>{
 const room=fixture(),next=commit(room,{kind:'create',requestId:'newTodoAfterMigration',text:'New todo',memo:'',completed:false});
 const active=orderedActivePersonalTodos(next.personal.uidA.todos,'uidA');assert.equal(active.length,2);assert.equal(active.at(-1).id,'todoA');assert.equal(Object.hasOwn(next.personal.uidB.todos.todoB,'completedAt'),false);
 assert.deepEqual(next.personal.uidB,room.personal.uidB);
 const cmd={kind:'reorder',requestId:'moveImportedTodo',todoId:'todoA',expectedRevision:0,direction:'up',baseline:active.map(row=>[row.id,row.revision])};
 const moved=commit(next,cmd);assert.equal(orderedActivePersonalTodos(moved.personal.uidA.todos,'uidA')[0].id,'todoA');
});
test('existing matching ownerUid survives inverse comparison; conflicting owner and unsupported UID never produce a draft',()=>{
 const r=source();r.todos.todoA.ownerUid='uidA';const p=prepare(r);assert.deepEqual(p.draft.personal.uidA.todos.todoA,r.todos.todoA);assert.equal(verify(r,p.draft).persistedRoundTripVerified,true);
 for(const value of ['uidB','',42]){const bad=source();bad.todos.todoA.ownerUid=value;const p=prepare(bad);assert.equal(p.report.reason,'todo-owner-conflict');assert.equal(p.draft,undefined);}
 const p2=prepare(source(),{...map(),['\u8077\u54e1A']:'uid A'});assert.equal(p2.report.reason,'todo-owner-unmapped');assert.equal(p2.draft,undefined);
});
test('unsupported imported ToDo shape requires manual review rather than invented values',()=>{
 for(const change of [t=>delete t.id,t=>t.id='other',t=>t.revision=-1,t=>t.revision='0',t=>t.completed='false',t=>t.text='',t=>t.text='x'.repeat(101),t=>t.memo=4,t=>t.order='1',t=>t.createdAt=-1,t=>t.completedAt='unknown']){const r=source();change(r.todos.todoA);const p=prepare(r);assert.equal(p.report.reason,'todo-record-unreviewed');assert.equal(p.draft,undefined);}
});
test('new ownerUid must survive exact persisted readback and must not be fabricated in the source',()=>{
 const r=source(),p=prepare(r);assert.ok(p.draft);const bad=structuredClone(p.draft);delete bad.personal.uidA.todos.todoA.ownerUid;assert.equal(verify(r,bad).reason,'persisted-draft-mismatch');
 const wrong=structuredClone(p.draft);wrong.personal.uidA.todos.todoA.ownerUid='uidB';assert.equal(verify(r,wrong).reason,'persisted-draft-mismatch');
 assert.equal(Object.hasOwn(r.todos.todoA,'ownerUid'),false);
});
test('revision zero promotion stays blocked until a real authorized edit increments the revision',()=>{
 const room=fixture();const command={todoId:'todoA',expectedRevision:0,requestId:'promoteImported',title:'Promoted imported task',description:'Body'};
 const context={...actor,generatedTaskId:'newTaskAfterMigration'};
 assert.equal(planRoomTodoPromotionV570(room,command,context).action,'deny');
 const edited=commit(room,update),result=planRoomTodoPromotionV570(edited,{...command,expectedRevision:1},context);
 assert.equal(result.action,'commit',result.reason);assert.equal(result.room.personal.uidA.todos.todoA.completed,true);assert.equal(result.room.personal.uidA.todos.todoA.revision,2);assert.equal(result.room.shared.tasks.newTaskAfterMigration.title,command.title);
});
test('real board projection accepts the migrated private ToDo when other collections use supported shapes',async()=>{
 const migrated=fixture();const isolated={...migrated,shared:{tasks:migrated.shared.tasks},personal:{uidA:{todos:migrated.personal.uidA.todos},uidB:{todos:migrated.personal.uidB.todos}}};
 const r=await readBoard(isolated);assert.equal(r.code,200);assert.deepEqual(r.body.board.todos,[{id:'todoA',text:migrated.personal.uidA.todos.todoA.text,completed:false,memo:migrated.personal.uidA.todos.todoA.memo,revision:0}]);
 const viewer=await readBoard(isolated,'uidB');assert.equal(viewer.code,200);assert.deepEqual(viewer.body.board.todos,[{id:'todoB',text:migrated.personal.uidB.todos.todoB.text,completed:true,memo:migrated.personal.uidB.todos.todoB.memo,revision:1}]);
 assert.equal(JSON.stringify(r.body).includes('todoB'),false);assert.equal(JSON.stringify(r.body.board.todos).includes('ownerUid'),false);
});
// Characterization of remaining blockers, not permissions to convert them.
test('imported task title edit preserves recurring links and unknown historical fields but cannot delete or change recurrence status',()=>{
 const room=fixture(),before=structuredClone(room),old=room.shared.tasks.taskA;
 const edit=planRoomTaskEditV578(room,{requestId:'editImportedTask',taskKey:'taskA',expectedRevision:0,title:'Revised task',description:'Revised body'},actor);
 assert.equal(edit.action,'commit',edit.reason);assert.deepEqual(edit.room.shared.tasks.taskA,{...old,title:'Revised task',description:'Revised body',revision:1,updatedAt:now});
 assert.deepEqual(edit.room.shared.schedules,room.shared.schedules);assert.deepEqual(edit.room.shared.knowledge,room.shared.knowledge);assert.deepEqual(room,before);
 assert.equal(projectStagedTaskLifecycleStatus(old,'taskA'),null);
 assert.equal(planStagedTaskLifecycle(room,{kind:'status',requestId:'legacyStatus',taskKey:'taskA',expectedRevision:0,status:'\u5b8c\u4e86',completedMemo:''},actor).action,'deny');
 assert.equal(planStagedTaskLifecycle(room,{kind:'delete',requestId:'legacyDelete',taskKey:'taskA',expectedRevision:0},actor).action,'deny');
});
test('recurring legacy schedule is not offered an editor or deletion; its original data remains intact',()=>{
 const room=fixture(),before=structuredClone(room),row=room.shared.schedules.scheduleA;
 assert.equal(projectStagedScheduleEditor(row,'scheduleA',room.shared.tasks),null);
 const result=planStagedScheduleWrite(room,{kind:'update',requestId:'legacySchedule',scheduleId:'scheduleA',expectedRevision:0,title:'Old schedule',startAt:'2026-12-05T00:00:00.000Z',endAt:'2026-12-05T01:00:00.000Z',location:'',memo:'Changed'},actor);
 assert.equal(result.action,'deny');assert.equal(planStagedScheduleWrite(room,{kind:'delete',requestId:'deleteLegacySchedule',scheduleId:'scheduleA',expectedRevision:0},actor).action,'deny');assert.deepEqual(room,before);
});
test('legacy linked knowledge cannot be edited or unlinked through a forged staged command',()=>{
 const room=fixture(),before=structuredClone(room),scope={uid:'uidA',roomId,displayName:'\u8077\u54e1A',role:'editor',canWriteShared:true};
 assert.notEqual(projectStagedKnowledgeEditor(room,{taskKey:'taskA',expectedTaskRevision:1},scope).status,'ok');
 const result=planStagedKnowledgeLifecycle(room,{kind:'unlink',requestId:'legacyKnowledge',taskKey:'taskA',expectedTaskRevision:1,knowledgeId:'knowledgeA',expectedKnowledgeRevision:1},actor);assert.deepEqual(result,{action:'deny',reason:'unreviewed-task'});assert.deepEqual(room,before);
});
test('whole old fixture still fails closed at formal board read rather than silently omitting incompatible records',async()=>{
 const room=fixture(),before=structuredClone(room);const r=await readBoard(room);assert.deepEqual(r,{code:503,body:{status:'unavailable'}});assert.deepEqual(room,before);
});
test('each incompatible legacy shared or private collection independently blocks the formal board read',async()=>{
 const migrated=fixture();
 for(const key of ['schedules','knowledge','businessMemos','taskStarts','inbox','reminders']){
  const isolated={...migrated,shared:{tasks:migrated.shared.tasks},personal:{uidA:{todos:migrated.personal.uidA.todos}}};
  if(['inbox','reminders'].includes(key))isolated.personal.uidA[key]=migrated.personal.uidA[key];else isolated.shared[key]=migrated.shared[key];
  assert.deepEqual(await readBoard(isolated),{code:503,body:{status:'unavailable'}},key);
 }
});

// Current source field names, not invented compatibility aliases. Read the
// complete projected room; assert every listed collection and owner scope.
test('source-grounded complete migrated board reads all supported collections without inventing fields or sharing private records',async()=>{
 const original=syntheticCurrentSchemaRoomV582(),before=structuredClone(original),prepared=prepare(original);
 assert.equal(prepared.report.reason,'emulator-projection-only');
 assert.equal(verify(original,prepared.draft).persistedRoundTripVerified,true);
 const room=authorized(prepared.draft),saved=structuredClone(room);
 for(const uid of ['uidA','uidB']){
  const a=uid==='uidA',r=await readBoard(room,uid);assert.equal(r.code,200);const b=r.body.board;
  assert.deepEqual(b.tasks.map(x=>x.id).sort(),['taskA','taskB']);
  assert.deepEqual(b.schedules,[{id:'scheduleA',title:'Synthetic current schedule',startAt:'2026-11-25T05:00:00.000Z',endAt:'2026-11-25T06:00:00.000Z'}]);
  assert.deepEqual(b.knowledge,[{id:'knowledgeA',title:'Synthetic current knowledge'}]);
  assert.deepEqual(b.businessMemos,[{id:'memoA',title:'Synthetic current memo A'},{id:'memoB',title:'Synthetic current memo B'}]);
  assert.deepEqual(b.taskStarts,[{id:'taskA',date:'2026-11-20'},{id:'taskB',date:''}]);
  assert.deepEqual(b.todos.map(x=>x.id),[a?'todoA':'todoB']);assert.deepEqual(b.stickyNotes,[]);
  assert.deepEqual(b.inbox,[{id:a?'eventA':'eventB',taskId:a?'taskA':'taskB',title:a?'Synthetic notice A':'Synthetic notice B',read:!a}]);
  assert.deepEqual(b.reminders,[{id:a?'taskA':'taskB',at:a?1795575600000:1795579200000,note:a?'Synthetic reminder A':'Synthetic reminder B'}]);
  assert.equal(Object.hasOwn(b.tasks[0],'lifecycleStatus'),false);
  assert.equal(Object.hasOwn(b,'knowledgePreviewAvailable'),false);
  const output=JSON.stringify(b);for(const privateValue of [a?'todoB':'todoA',a?'eventB':'eventA',a?'Synthetic reminder B':'Synthetic reminder A','Private synthetic body A','Private synthetic body B','Synthetic schedule memo','Synthetic checkpoint','Synthetic memo body','ownerUid','recurrenceSeriesId'])assert.equal(output.includes(privateValue),false,privateValue);
 }
 assert.deepEqual(room,saved);assert.deepEqual(original,before);
 for(const key of ['schedules','knowledge','businessMemos','taskStarts'])assert.deepEqual(prepared.draft.shared[key],original[key]);
});
test('missing private sections do not generate empty RTDB maps or block complete board read',async()=>{
 const r=syntheticCurrentSchemaRoomV582();delete r.workflowV152.inbox['\u8077\u54e1A'];delete r.workflowV148.reminders['\u8077\u54e1B'];
 const p=prepare(r);assert.equal(p.report.reason,'emulator-projection-only');
 assert.deepEqual(Object.keys(p.draft.personal.uidA).sort(),['reminders','todos']);assert.deepEqual(Object.keys(p.draft.personal.uidB).sort(),['inbox','todos']);
 assert.equal(verify(r,p.draft).persistedRoundTripVerified,true);
 const room=authorized(p.draft),a=(await readBoard(room,'uidA')).body.board,b=(await readBoard(room,'uidB')).body.board;
 assert.deepEqual(a.inbox,[]);assert.equal(a.reminders.length,1);assert.equal(b.inbox.length,1);assert.deepEqual(b.reminders,[]);
});
test('workflow containing only moved private sections omits generated empty rest without dropping the source section',async()=>{
 const r=syntheticCurrentSchemaRoomV582();r.workflowV148={reminders:r.workflowV148.reminders};r.workflowV152={inbox:r.workflowV152.inbox};
 const p=prepare(r);assert.equal(p.report.reason,'emulator-projection-only');assert.equal(Object.hasOwn(p.draft.internal,'workflowV148Rest'),false);assert.equal(Object.hasOwn(p.draft.internal,'workflowV152Rest'),false);assert.equal(verify(r,p.draft).persistedRoundTripVerified,true);assert.equal((await readBoard(authorized(p.draft))).code,200);
});
test('rooms with no private or no shared records omit only generated empty roots',async()=>{
 const shared=syntheticCurrentSchemaRoomV582();delete shared.todos;delete shared.workflowV148;delete shared.workflowV152;
 const s=prepare(shared);assert.equal(s.report.reason,'emulator-projection-only');assert.equal(Object.hasOwn(s.draft,'personal'),false);assert.equal(verify(shared,s.draft).persistedRoundTripVerified,true);
 const a=(await readBoard(authorized(s.draft))).body.board;assert.equal(a.tasks.length,2);assert.deepEqual(a.todos,[]);assert.deepEqual(a.inbox,[]);
 const full=syntheticCurrentSchemaRoomV582(),privateOnly={meta:full.meta,todos:full.todos};const p=prepare(privateOnly);assert.equal(p.report.reason,'emulator-projection-only');assert.equal(Object.hasOwn(p.draft,'shared'),false);assert.equal(verify(privateOnly,p.draft).persistedRoundTripVerified,true);
 const b=(await readBoard(authorized(p.draft))).body.board;assert.deepEqual(b.tasks,[]);assert.equal(b.todos.length,1);assert.deepEqual(b.schedules,[]);
});
test('explicit empty legacy containers remain persistence hazards even when projection has no corresponding branch',()=>{
 for(const change of [r=>r.todos={},r=>r.workflowV148.reminders={},r=>r.workflowV152.inbox={},r=>r.workflowV152.inbox['\u8077\u54e1A']={},r=>r.schedules={}]){
  const r=syntheticCurrentSchemaRoomV582();change(r);const p=prepare(r);assert.equal(p.draft,undefined);assert.equal(p.report.reason,'unsafe-rtdb-empty-or-null-values');assert.ok(p.report.persistenceHazards>=1);
 }
});

const finishImported={kind:'status',requestId:'finishOrdinaryImported',taskKey:'ordinaryLegacy',expectedRevision:0,status:'\u5b8c\u4e86',completedMemo:'Verified synthetic completion'};
const editImportedSchedule={kind:'update',requestId:'editOrdinarySchedule',scheduleId:'ordinarySchedule',expectedRevision:0,title:'Edited ordinary schedule',startAt:'2026-11-25T05:00:00.000Z',endAt:'2026-11-25T06:00:00.000Z',location:'Synthetic location',memo:'Updated memo'};
const rejectedCandidate=result=>{assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);};
test('ordinary migrated task can complete and reopen without manufacturing creation proof or modifying its relationships',async()=>{
 const source=ordinarySource(),before=structuredClone(source),room=fixture(source),saved=structuredClone(room),old=room.shared.tasks.ordinaryLegacy;
 const board=await readBoard(room);assert.equal(board.code,200);assert.equal(board.body.board.tasks.find(x=>x.id==='ordinaryLegacy').lifecycleStatus,'\u5bfe\u5fdc\u4e2d');
 rejectedCandidate(planStagedTaskLifecycle(room,finishImported,{...actor,uid:'uidB'}));
 const result=planStagedTaskLifecycle(room,finishImported,actor);assert.equal(result.action,'commit',result.reason);const row=result.room.shared.tasks.ordinaryLegacy;
 assert.equal(row.status,'\u5b8c\u4e86');assert.equal(row.revision,1);assert.equal(row.completedAt,now);assert.equal(row.completedMemo,finishImported.completedMemo);
 assert.deepEqual(row.recurrenceRule,old.recurrenceRule);assert.deepEqual(row.history.slice(0,-1),old.history);assert.equal(row.history.at(-1).author,'\u8077\u54e1A');assert.deepEqual(row.futureExtension,old.futureExtension);
 assert.deepEqual(result.room.shared.schedules,room.shared.schedules);assert.deepEqual(result.room.shared.knowledge,room.shared.knowledge);assert.deepEqual(result.room.personal,room.personal);
 assert.equal(result.room.operations.taskLifecycleWrites.uidA.finishOrdinaryImported.kind,'status');
 const reopen={...finishImported,requestId:'reopenOrdinaryImported',expectedRevision:1,status:'\u5bfe\u5fdc\u4e2d',completedMemo:''};
 const next=planStagedTaskLifecycle(result.room,reopen,{...actor,now:now+10});assert.equal(next.action,'commit',next.reason);assert.equal(next.room.shared.tasks.ordinaryLegacy.completedAt,0);assert.equal(next.room.shared.tasks.ordinaryLegacy.completedMemo,'');assert.equal(next.revision,2);
 assert.deepEqual(planStagedTaskLifecycle(next.room,finishImported,actor),{action:'replayed',taskKey:'ordinaryLegacy',revision:1});
 rejectedCandidate(planStagedTaskLifecycle(next.room,{kind:'delete',requestId:'deleteOld',taskKey:'ordinaryLegacy',expectedRevision:2},actor));
 assert.deepEqual(room,saved);assert.deepEqual(source,before);
});
test('ordinary migrated schedule can edit title and memo while preserving task association and original metadata',async()=>{
 const room=fixture(ordinarySource()),old=room.shared.schedules.ordinarySchedule,before=structuredClone(room);
 const b=(await readBoard(room)).body.board;assert.deepEqual(b.schedules.find(x=>x.id==='ordinarySchedule').editor,{revision:0,assignee:old.assignee,category:old.category,location:old.location,memo:old.memo,relatedTaskId:'ordinaryLegacy'});
 rejectedCandidate(planStagedScheduleWrite(room,editImportedSchedule,{...actor,uid:'uidB'}));
 const result=planStagedScheduleWrite(room,editImportedSchedule,actor);assert.equal(result.action,'commit',result.reason);const row=result.room.shared.schedules.ordinarySchedule;
 assert.deepEqual({...row,lastChange:undefined},{...old,title:editImportedSchedule.title,memo:editImportedSchedule.memo,revision:1,updatedAt:now,updatedBy:'\u8077\u54e1A',lastChange:undefined});
 assert.deepEqual(result.room.shared.tasks,room.shared.tasks);assert.deepEqual(result.room.personal,room.personal);assert.deepEqual(planStagedScheduleWrite(result.room,editImportedSchedule,actor),{action:'replayed',scheduleId:'ordinarySchedule',revision:1});
 rejectedCandidate(planStagedScheduleWrite(result.room,{...editImportedSchedule,requestId:'staleSchedule'},actor));
 rejectedCandidate(planStagedScheduleWrite(result.room,{kind:'delete',requestId:'deleteOldSchedule',scheduleId:'ordinarySchedule',expectedRevision:1},actor));
 assert.deepEqual(room,before);
});
test('contradictory or unknown task recurrence metadata cannot offer or apply ordinary status change',async()=>{
 for(const patch of [{seriesId:0},{occurrenceDate:0},{anchorDate:'2026-11-25'},{endDate:'2027-01-25'},{generatedCount:1},{selectedDates:['2026-12-25']},{endMode:'date'},{type:'monthly'},{interval:0},{weekdays:[8]},{weekdays:[3,3]},{nth:4},{weekday:-1},{monthDay:32},{count:0},{selectedDates:null}]){
  const room=fixture(ordinarySource());Object.assign(room.shared.tasks.ordinaryLegacy.recurrenceRule,patch);const before=structuredClone(room);
  assert.equal(projectStagedTaskLifecycleStatus(room.shared.tasks.ordinaryLegacy,'ordinaryLegacy'),null,JSON.stringify(patch));
  rejectedCandidate(planStagedTaskLifecycle(room,finishImported,actor));
  const response=await readBoard(room);assert.equal(response.code,200);assert.equal(Object.hasOwn(response.body.board.tasks.find(x=>x.id==='ordinaryLegacy'),'lifecycleStatus'),false);
  assert.deepEqual(room,before);
 }
});
test('the same contradictory task recurrence cannot bypass knowledge and delete guards',()=>{
 const r=fixture(ordinarySource());const made=planStagedTaskLifecycle(r,{kind:'create',requestId:'formalForRecurrence',title:'Synthetic formal task',description:'Body'},actor);assert.equal(made.action,'commit',made.reason);
 const taskKey=made.taskKey;
 for(const patch of [{anchorDate:'2026-11-25'},{generatedCount:1},{selectedDates:['2026-12-25']},{type:'monthly'}]){
  const room=structuredClone(made.room);room.shared.tasks[taskKey].recurrenceRule={...ordinaryRule(),...patch};const before=structuredClone(room);
  rejectedCandidate(planStagedKnowledgeLifecycle(room,{kind:'create',requestId:'knowledgeRecurrence',taskKey,expectedTaskRevision:1,values:{title:'Guide',summary:'',symptom:'',action:'',checkpoint:''}},actor));
  rejectedCandidate(planStagedTaskLifecycle(room,{kind:'delete',requestId:'deleteRecurrence',taskKey,expectedRevision:1},actor));assert.deepEqual(room,before);
 }
});
test('alternate schedule recurrence metadata cannot offer or apply an ordinary edit',async()=>{
 for(const patch of [{recurrence:{type:'monthly'}},{recurrence:'weekly'},{recurrenceRule:{generatedCount:2}}]){
  const room=fixture(ordinarySource());const row=room.shared.schedules.ordinarySchedule;row.relatedTaskId='';Object.assign(row,patch);const before=structuredClone(room);
  assert.equal(projectStagedScheduleEditor(row,'ordinarySchedule',room.shared.tasks),null);
  rejectedCandidate(planStagedScheduleWrite(room,editImportedSchedule,actor));
  const response=await readBoard(room);assert.equal(response.code,200);assert.equal(Object.hasOwn(response.body.board.schedules.find(x=>x.id==='ordinarySchedule'),'editor'),false);assert.deepEqual(room,before);
 }
});
test('valid inactive task rules retain compatibility with the existing formal knowledge and deletion planners',()=>{
 const made=planStagedTaskLifecycle(fixture(ordinarySource()),{kind:'create',requestId:'formalInactiveRule',title:'Synthetic formal task',description:'Body'},actor);assert.equal(made.action,'commit',made.reason);
 for(const rule of [{...ordinaryRule(),selectedDates:[]},{seriesId:made.taskKey,occurrenceDate:''},{}]){
  const room=structuredClone(made.room),taskKey=made.taskKey;room.shared.tasks[taskKey].recurrenceRule=rule;
  assert.equal(projectStagedTaskLifecycleStatus(room.shared.tasks[taskKey],taskKey),'\u672a\u7740\u624b');
  const k=planStagedKnowledgeLifecycle(room,{kind:'create',requestId:'knowledgeInactiveRule',taskKey,expectedTaskRevision:1,values:{title:'Guide',summary:'',symptom:'',action:'',checkpoint:''}},actor);assert.equal(k.action,'commit',k.reason);
  const d=planStagedTaskLifecycle(room,{kind:'delete',requestId:'deleteInactiveRule',taskKey,expectedRevision:1},actor);assert.equal(d.action,'commit',d.reason);
 }
});

test('incoming recurrence links hide ordinary task status and reject a fresh mutation',async()=>{
 for(const patch of [{recurringParentId:'ordinaryLegacy'},{nextRecurringTaskId:'ordinaryLegacy'},{recurrenceRule:{seriesId:'ordinaryLegacy'}}]){
  const room=fixture(ordinarySource());
  room.shared.tasks.reverse={id:'reverse',title:'Synthetic reverse reference',revision:0,...patch};
  const before=structuredClone(room),tasks=room.shared.tasks;
  assert.equal(projectStagedTaskLifecycleStatus(tasks.ordinaryLegacy,'ordinaryLegacy',tasks),null);
  rejectedCandidate(planStagedTaskLifecycle(room,finishImported,actor));
  const response=await readBoard(room);assert.equal(response.code,200);
  assert.equal(Object.hasOwn(response.body.board.tasks.find(x=>x.id==='ordinaryLegacy'),'lifecycleStatus'),false);
  assert.deepEqual(room,before);
 }
});
test('unrelated text references do not disable ordinary task status or schedule editing',async()=>{
 const room=fixture(ordinarySource());
 room.shared.tasks.reverse={id:'reverse',title:'Synthetic unrelated record',revision:0,description:'ordinaryLegacy',recurringParentId:'otherTask',recurrenceRule:{seriesId:'otherTask'}};
 const response=await readBoard(room);assert.equal(response.code,200);
 assert.equal(response.body.board.tasks.find(x=>x.id==='ordinaryLegacy').lifecycleStatus,'\u5bfe\u5fdc\u4e2d');
 assert.equal(planStagedTaskLifecycle(room,finishImported,actor).action,'commit');
 assert.equal(planStagedScheduleWrite(room,editImportedSchedule,actor).action,'commit');
});
test('incoming recurrence links block new knowledge mutations and hide the editor',()=>{
 const made=planStagedTaskLifecycle(fixture(ordinarySource()),{kind:'create',requestId:'formalReverseLink',title:'Synthetic formal task',description:'Body'},actor);assert.equal(made.action,'commit',made.reason);
 const taskKey=made.taskKey,scope={uid:'uidA',roomId,role:'editor',displayName:'\u8077\u54e1A',canWriteShared:true};
 const create={kind:'create',requestId:'knowledgeReverseLink',taskKey,expectedTaskRevision:1,values:{title:'Guide',summary:'',symptom:'',action:'',checkpoint:''}};
 const created=planStagedKnowledgeLifecycle(made.room,create,actor);assert.equal(created.action,'commit',created.reason);
 for(const patch of [{recurringParentId:taskKey},{nextRecurringTaskId:taskKey},{recurrenceRule:{seriesId:taskKey}}]){
  const room=structuredClone(made.room);room.shared.tasks.reverse={id:'reverse',title:'Synthetic reverse reference',revision:0,...patch};
  const before=structuredClone(room);
  rejectedCandidate(planStagedKnowledgeLifecycle(room,create,actor));
  assert.notEqual(projectStagedKnowledgeEditor(room,{taskKey,expectedTaskRevision:1},scope).status,'ok');
  assert.deepEqual(room,before);
  const existing=structuredClone(created.room);existing.shared.tasks.reverse=room.shared.tasks.reverse;
  const beforeExisting=structuredClone(existing);
  const edit={kind:'edit',requestId:'editReverseKnowledge',taskKey,expectedTaskRevision:2,knowledgeId:created.knowledgeId,expectedKnowledgeRevision:1,values:{...create.values,title:'Updated guide'}};
  const unlink={kind:'unlink',requestId:'unlinkReverseKnowledge',taskKey,expectedTaskRevision:2,knowledgeId:created.knowledgeId,expectedKnowledgeRevision:1};
  rejectedCandidate(planStagedKnowledgeLifecycle(existing,edit,actor));
  rejectedCandidate(planStagedKnowledgeLifecycle(existing,unlink,actor));
  assert.deepEqual(planStagedKnowledgeLifecycle(existing,create,actor),{action:'replayed',taskKey,taskRevision:2,knowledgeId:created.knowledgeId,knowledgeRevision:1});
  assert.deepEqual(existing,beforeExisting);
 }
});

test('migrated custom status and personal settings support reviewed transitions without exposing private options',async()=>{
 const source=ordinarySource(),status='\u696d\u8005\u78ba\u8a8d\u4e2d';
 source.tasks.ordinaryLegacy.status=status;
 source.meta.statusesByUser={'\u8077\u54e1A':[status,'Unused A','\u5b8c\u4e86'],'\u8077\u54e1B':['Unused B','\u5b8c\u4e86']};
 source.meta.statuses=[status,'\u5b8c\u4e86'];
 const original=structuredClone(source),p=prepare(source);assert.equal(p.report.reason,'emulator-projection-only');
 assert.deepEqual(p.draft.internal.meta,source.meta);
 assert.equal(p.draft.shared.tasks.ordinaryLegacy.status,status);
 assert.equal(verify(source,p.draft).persistedRoundTripVerified,true);
 const room=authorized(p.draft),before=structuredClone(room);
 for(const uid of ['uidA','uidB']){
  const r=await readBoard(room,uid);assert.equal(r.code,200);
  const row=r.body.board.tasks.find(x=>x.id==='ordinaryLegacy');
  assert.equal(row.customLifecycleStatus,status);assert.equal(Object.hasOwn(row,'lifecycleStatus'),false);assert.equal(Object.hasOwn(row,'readOnlyStatus'),false);
  for(const text of ['statusesByUser','Unused A','Unused B'])assert.equal(JSON.stringify(r.body).includes(text),false);
 }
 rejectedCandidate(planStagedTaskLifecycle(room,finishImported,{...actor,uid:'uidB'}));
 rejectedCandidate(planStagedTaskLifecycle(room,{...finishImported,status:'Unused B',completedMemo:''},actor));
 const move={...finishImported,status:'Unused A',completedMemo:''};
 const moved=planStagedTaskLifecycle(room,move,actor);assert.equal(moved.action,'commit',moved.reason);
 assert.equal(moved.room.shared.tasks.ordinaryLegacy.status,'Unused A');
 const finish={...finishImported,requestId:'finishCustomImported',expectedRevision:1};
 const finished=planStagedTaskLifecycle(moved.room,finish,{...actor,now:now+10});assert.equal(finished.action,'commit',finished.reason);
 assert.equal(finished.room.shared.tasks.ordinaryLegacy.completedAt,now+10);
 assert.equal(finished.room.shared.tasks.ordinaryLegacy.completedMemo,finish.completedMemo);
 const reopen={...move,requestId:'reopenCustomImported',expectedRevision:2,status};
 const reopened=planStagedTaskLifecycle(finished.room,reopen,{...actor,now:now+20});assert.equal(reopened.action,'commit',reopened.reason);
 const saved=reopened.room.shared.tasks.ordinaryLegacy;
 assert.equal(saved.status,status);assert.equal(saved.completedAt,0);assert.equal(saved.completedMemo,'');assert.equal(saved.revision,3);
 assert.deepEqual(saved.history.slice(0,-3),room.shared.tasks.ordinaryLegacy.history);
 assert.deepEqual(saved.recurrenceRule,room.shared.tasks.ordinaryLegacy.recurrenceRule);
 assert.deepEqual(saved.futureExtension,room.shared.tasks.ordinaryLegacy.futureExtension);
 assert.deepEqual(reopened.room.personal,room.personal);assert.deepEqual(reopened.room.internal.meta,room.internal.meta);
 assert.deepEqual(reopened.room.shared.schedules,room.shared.schedules);assert.deepEqual(reopened.room.shared.knowledge,room.shared.knowledge);
 assert.deepEqual(planStagedTaskLifecycle(reopened.room,finish,actor),{action:'replayed',taskKey:'ordinaryLegacy',revision:2});
 rejectedCandidate(planStagedTaskLifecycle(reopened.room,{kind:'delete',taskKey:'ordinaryLegacy',requestId:'deleteCustomImported',expectedRevision:3},actor));
 const edit=planRoomTaskEditV578(room,{taskKey:'ordinaryLegacy',requestId:'editCustomTitle',expectedRevision:0,title:'Edited ordinary title',description:'Keep original body'},actor);
 assert.equal(edit.action,'commit');assert.equal(edit.room.shared.tasks.ordinaryLegacy.status,status);
 assert.deepEqual(edit.room.internal.meta,room.internal.meta);
 assert.deepEqual(room,before);assert.deepEqual(source,original);
});

test('UID status settings draft keeps ordered lists, preserves unresolved owner and never binds global fallback',()=>{
 const r=syntheticCurrentSchemaRoomV582(),beforeMapping=map();
 const a='\u8077\u54e1A',b='\u8077\u54e1B',done='\u5b8c\u4e86';
 r.meta.statusesByUser={[a]:['Waiting A',done],[b]:['Waiting B',done],Unknown:['Unresolved setting',done]};
 r.meta.statuses=['Last writer',done];
 const before=structuredClone(r),p=prepare(r,beforeMapping);
 assert.equal(p.report.reason,'emulator-projection-only');
 assert.deepEqual(p.draft.personal.uidA.statusSettings,{ownerUid:'uidA',statuses:['Waiting A',done]});
 assert.deepEqual(p.draft.personal.uidB.statusSettings,{ownerUid:'uidB',statuses:['Waiting B',done]});
 assert.deepEqual(Object.keys(p.draft.personal).sort(),['uidA','uidB']);
 assert.deepEqual(p.draft.internal.meta,r.meta);
 assert.equal(p.report.statusSettings.eligibleOwners,2);
 assert.equal(p.report.statusSettings.blockedOwners,1);
 assert.equal(p.report.statusSettings.settingsMapReviewed,false);
 assert.equal(p.report.statusSettings.legacyFallbackPresent,true);
 assert.equal(p.report.statusSettings.identityApprovalVerified,false);
 assert.equal(p.report.statusSettings.deviceReconciliationRequired,true);
 for(const value of [a,b,'uidA','Waiting A','Unknown','Last writer','Unresolved setting'])assert.equal(JSON.stringify(p.report.statusSettings).includes(value),false);
 assert.equal(verify(r,p.draft).persistedRoundTripVerified,true);
 const corrupt=structuredClone(p.draft);corrupt.personal.uidA.statusSettings=corrupt.personal.uidB.statusSettings;
 assert.equal(verify(r,corrupt).reason,'persisted-draft-mismatch');
 assert.deepEqual(r,before);
});
test('global-only status settings remain archival and do not create per-UID settings',()=>{
 const r=syntheticCurrentSchemaRoomV582();
 r.meta.statuses=['Unowned fallback','\u5b8c\u4e86'];
 const p=prepare(r);assert.equal(p.report.reason,'emulator-projection-only');
 assert.deepEqual(p.draft.internal.meta,r.meta);
 assert.equal(p.report.statusSettings.legacyFallbackPresent,true);
 assert.equal(p.report.statusSettings.eligibleOwners,0);
 for(const person of Object.values(p.draft.personal))assert.equal(Object.hasOwn(person,'statusSettings'),false);
 assert.equal(verify(r,p.draft).persistedRoundTripVerified,true);
});
test('duplicate normalized owner is not assigned even when both explicit UID mappings exist',()=>{
 const a='\u8077\u54e1A',b='\u8077\u54e1B',alias='\u8077 \u54e1A';
 const full=syntheticCurrentSchemaRoomV582();
 const r={meta:{...full.meta,users:[a,b,alias],statusesByUser:{[a]:['Ambiguous','\u5b8c\u4e86'],[b]:['Unambiguous','\u5b8c\u4e86']}},tasks:full.tasks};
 const p=prepare(r,{...map(),[alias]:'uidAlias'});
 assert.equal(p.report.reason,'emulator-projection-only');
 assert.deepEqual(p.draft.personal,{uidB:{statusSettings:{ownerUid:'uidB',statuses:['Unambiguous','\u5b8c\u4e86']}}});
 assert.deepEqual(p.draft.internal.meta,r.meta);
 assert.equal(p.report.statusSettings.blockedOwners,1);
});
