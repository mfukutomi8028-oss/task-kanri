import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSyntheticLosslessDraftV582,verifySyntheticPersistedRoundTripV582} from '../security/classic-lossless-schema-v576.mjs';
import {syntheticRoomV582,syntheticUidMapV582,syntheticEmulatorOptionsV582,syntheticCurrentSchemaRoomV582} from './synthetic-room-v582.mjs';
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
