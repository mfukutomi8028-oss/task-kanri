// Ver.582: Synthetic-only persistence/rollback checks, exclusively on
// localhost RTDB Emulator. NEVER connect to or modify a production project.
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { planPersonalStickyWrite } from '../security/staged-personal-sticky-write.mjs';
import { planPersonalTodoWrite } from '../security/staged-personal-todo-write.mjs';
import { planStagedTaskLifecycle } from '../security/staged-task-lifecycle.mjs';
import { planStagedScheduleWrite } from '../security/staged-schedule-write.mjs';
import { dispatchFormalPreviewRequest } from './staged-auth-ui-v580/formal-preview-http.mjs';
import { DEMO_PROJECT_V573, DEMO_DB_URL_V573 } from '../security/firebase-admin-staging-v573.mjs';
import {
  evaluateLosslessSchemaV576, prepareSyntheticLosslessDraftV582,
  verifySyntheticPersistedRoundTripV582
} from '../security/classic-lossless-schema-v576.mjs';
import {
  syntheticRoomV582, syntheticUidMapV582, syntheticEmulatorOptionsV582,
  syntheticStickyRoomV582, syntheticStickyUidMapV582, syntheticCurrentSchemaRoomV582, syntheticOrdinaryMutationRoomV582
} from './synthetic-room-v582.mjs';

const options=syntheticEmulatorOptionsV582();
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001'
  || DEMO_PROJECT_V573!==options.projectId
  || !DEMO_PROJECT_V573.startsWith('demo-'))
  throw Error('LOCAL demo RTDB Emulator is required; production access refused');

const app=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},
  'v582-migration-isolated');
const db=getDatabase(app);
const sourceRef=db.ref('rooms/demo-v582-legacy');
const stageRef=db.ref('roomsV2/demo-v582-target');
const identity=syntheticUidMapV582();

function noPrivateFields(report){
  const text=JSON.stringify(report);
  for(const privateValue of ['職員A','職員B','架空の月次点検',
    '架空の業務メモ','uidA','uidB','todoA','taskA']){
    assert.equal(text.includes(privateValue),false,'diagnostic output must not contain records');
  }
}
try {
  // Both paths are fixed, demo-prefixed and inside this isolated instance.
  await sourceRef.set(syntheticRoomV582());
  const baseline=(await sourceRef.get()).val();
  assert.equal(baseline.meta.migrationFixture,'v582-synthetic');
  const before=structuredClone(baseline);
  const original=evaluateLosslessSchemaV576(baseline,identity);
  assert.equal(original.result,'NO_GO');
  assert.equal(original.roundTripVerified,true);
  noPrivateFields(original);

  const prepared=prepareSyntheticLosslessDraftV582(baseline,identity,options);
  assert.equal(prepared.report.result,'NO_GO');
  assert.equal(prepared.report.reason,'emulator-projection-only');
  assert.ok(prepared.draft);
  noPrivateFields(prepared.report);

  // Verify real projection paths without modifying input Classic records.
  assert.equal(prepared.draft.shared.tasks.taskA.title,baseline.tasks.taskA.title);
  assert.equal(prepared.draft.shared.schedules.scheduleA.relatedTaskId,'taskA');
  assert.equal(prepared.draft.shared.businessMemos.memoA.paperColor,'#f7c9d7');
  assert.equal(prepared.draft.personal.uidA.todos.todoA.memo,baseline.todos.todoA.memo);
  assert.equal(prepared.draft.personal.uidB.todos.todoB.owner,baseline.todos.todoB.owner);
  assert.equal(prepared.draft.personal.uidA.inbox.eventA.taskId,'taskA');
  assert.equal(prepared.draft.personal.uidB.reminders.taskB.notifyAt,1761000300);
  assert.equal(prepared.draft.internal.workflowV152Rest.futureExtension.retain,'unknown-field');

  // Stage into a disposable dummy node, inspect persisted bytes/structure,
  // and test rollback to a PREVIOUSLY EXISTING target value.
  const prior={marker:'preexisting-synthetic-target',revision:3};
  await stageRef.set(prior);
  const priorPersisted=(await stageRef.get()).val();
  assert.deepEqual(priorPersisted,prior);
  try {
    await stageRef.set(prepared.draft);
    const staged=(await stageRef.get()).val();
    const unchanged=(await sourceRef.get()).val();
    const verified=verifySyntheticPersistedRoundTripV582(
      baseline,identity,staged,unchanged,options);
    assert.equal(verified.result,'NO_GO');
    assert.equal(verified.reason,'emulator-persistence-verified');
    assert.equal(verified.roundTripVerified,true);
    assert.equal(verified.persistedRoundTripVerified,true);
    assert.equal(verified.draftDeployable,false);
    noPrivateFields(verified);
    assert.deepEqual(unchanged,before,'legacy source must remain untouched');

    // The imported owner UID is established by the isolated mapping, not by
    // a legacy display name. Supply independent synthetic authorization only
    // for this temporary writer drill; the lossless draft itself grants none.
    assert.deepEqual(staged.personal.uidA.todos.todoA,{...baseline.todos.todoA,ownerUid:'uidA'});
    assert.deepEqual(staged.personal.uidB.todos.todoB,{...baseline.todos.todoB,ownerUid:'uidB'});
    assert.equal(Object.hasOwn(staged,'access'),false);
    assert.equal(Object.hasOwn(staged,'operations'),false);
    const authorized=structuredClone(staged);
    authorized.access={members:{uidA:'editor',uidB:'viewer'}};
    authorized.internal.identities={uidA:{approved:true,displayName:'Synthetic A'},uidB:{approved:true,displayName:'Synthetic B'}};
    const command={kind:'update',requestId:'editImportedTodo',todoId:'todoA',expectedRevision:0,text:'Edited synthetic ToDo',memo:'Revised synthetic memo',completed:false};
    const actor={uid:'uidA',roomId:options.targetRoomId,now:1796263200000};
    assert.equal(planPersonalTodoWrite(authorized,command,{...actor,uid:'uidB'}).action,'deny');
    const updated=planPersonalTodoWrite(authorized,command,actor);
    assert.equal(updated.action,'commit',updated.reason);
    try{
      await stageRef.set(updated.room);
      const readback=(await stageRef.get()).val();
      assert.deepEqual(readback,updated.room);
      assert.equal(readback.personal.uidA.todos.todoA.revision,1);
      assert.equal(readback.personal.uidA.todos.todoA.owner,baseline.todos.todoA.owner);
      assert.equal(readback.personal.uidA.todos.todoA.ownerUid,'uidA');
      assert.deepEqual(readback.personal.uidB,staged.personal.uidB);
      assert.deepEqual(planPersonalTodoWrite(readback,command,actor),{action:'replayed',todoId:'todoA',revision:1});
      const deletion={kind:'delete',requestId:'deleteImportedTodo',todoId:'todoA',expectedRevision:1};
      const removed=planPersonalTodoWrite(readback,deletion,actor);
      assert.equal(removed.action,'commit',removed.reason);
      assert.equal(Object.hasOwn(removed.room.personal.uidA.todos,'todoA'),false);
      assert.equal(removed.room.operations.personalTodoTombstones.uidA.todoA,2);
      assert.deepEqual(planPersonalTodoWrite(removed.room,command,actor),{action:'replayed',todoId:'todoA',revision:1});
      assert.deepEqual(removed.room.personal.uidB,staged.personal.uidB);
      assert.deepEqual((await sourceRef.get()).val(),before);
    }finally{await stageRef.set(staged);}
    assert.deepEqual((await stageRef.get()).val(),staged);
    console.log('ORIGIN_SYNTHETIC_MIGRATED_TODO_WRITE_PASSED: localhost only');

    await stageRef.child('shared/businessMemos/memoA/paperColor').set('#000000');
    const corrupted=(await stageRef.get()).val();
    const mismatched=verifySyntheticPersistedRoundTripV582(
      baseline,identity,corrupted,unchanged,options);
    assert.equal(mismatched.result,'NO_GO');
    assert.equal(mismatched.reason,'persisted-draft-mismatch');
    assert.equal(mismatched.persistedRoundTripVerified,false);
    noPrivateFields(mismatched);

    // Simulate a concurrent source write: reject even a valid target snapshot.
    await sourceRef.child('tasks/taskA/status').set('別の端末が編集');
    const changedSource=(await sourceRef.get()).val();
    const concurrent=verifySyntheticPersistedRoundTripV582(
      baseline,identity,staged,changedSource,options);
    assert.equal(concurrent.reason,'source-changed-during-staging');
    assert.equal(concurrent.persistedRoundTripVerified,false);
    noPrivateFields(concurrent);
    await sourceRef.set(before);
  } finally {
    // Roll back only the isolated candidate; restore previous dummy content.
    await stageRef.set(priorPersisted);
  }
  assert.deepEqual((await stageRef.get()).val(),prior);
  assert.deepEqual((await sourceRef.get()).val(),before);
  console.log('VER582_SYNTHETIC_PERSISTED_ROUNDTRIP_ROLLBACK_PASSED: localhost only');

  // Reuse the same two fixed isolated paths for the later Origin collection.
  // This remains a persistence drill, not an identity approval or cutover.
  const stickySource=syntheticStickyRoomV582(),stickyIdentity=syntheticStickyUidMapV582();
  await sourceRef.set(stickySource);
  try {
    const stickyBaseline=(await sourceRef.get()).val();
    assert.deepEqual(stickyBaseline,stickySource);
    const prepared=prepareSyntheticLosslessDraftV582(stickyBaseline,stickyIdentity,options);
    assert.equal(prepared.report.reason,'emulator-projection-only');
    assert.equal(prepared.report.counts.personalStickyNotes,3);
    assert.equal(prepared.report.draftDeployable,false);
    noPrivateFields(prepared.report);
    assert.ok(prepared.draft);
    await stageRef.set(prepared.draft);
    const persisted=(await stageRef.get()).val();
    const unchanged=(await sourceRef.get()).val();
    const checked=verifySyntheticPersistedRoundTripV582(
      stickyBaseline,stickyIdentity,persisted,unchanged,options);
    assert.equal(checked.reason,'emulator-persistence-verified');
    assert.equal(checked.persistedRoundTripVerified,true);
    assert.equal(checked.result,'NO_GO');
    noPrivateFields(checked);
    for(const [key,uid] of [['u_e881b7e593a141','uidA'],['u_e881b7e593a142','uidB'],['u_e881b7e593a143','uidC']]){
      assert.deepEqual(persisted.personal[uid].stickyNotes.noteShared,{
        ...stickyBaseline.personalStickyNotes[key].noteShared,
        ownerUid:uid,roomId:options.targetRoomId
      });
    }
    assert.deepEqual(Object.keys(persisted.personal.uidC),['stickyNotes']);
    assert.equal(Object.hasOwn(persisted,'access'),false);
    assert.equal(Object.hasOwn(persisted,'operations'),false);
    assert.deepEqual(unchanged,stickyBaseline);

    // Exercise the actual write planner in memory only. Authorization is a
    // separately supplied synthetic fixture, not derived from legacy names.
    const isolated={...structuredClone(persisted),
      access:{members:{uidA:'editor',uidB:'viewer',uidC:'viewer'}}};
    isolated.internal.identities={uidA:{approved:true},uidB:{approved:true},uidC:{approved:true}};
    const command={kind:'update',requestId:'migrateAppearance',noteId:'noteShared',
      field:'appearance',expectedRevision:2,values:{color:'sky'}};
    const context={uid:'uidA',roomId:options.targetRoomId,now:1795230000020};
    const edit=planPersonalStickyWrite(isolated,command,context);
    assert.equal(edit.action,'commit');
    const note=edit.room.personal.uidA.stickyNotes.noteShared;
    assert.equal(note.appearance.color,'sky');
    assert.equal(note.appearance.revision,3);
    assert.deepEqual(note.content,persisted.personal.uidA.stickyNotes.noteShared.content);
    assert.deepEqual(note.layout,persisted.personal.uidA.stickyNotes.noteShared.layout);
    assert.deepEqual(edit.room.personal.uidB,persisted.personal.uidB);
    assert.deepEqual(edit.room.personal.uidC,persisted.personal.uidC);
    assert.equal(planPersonalStickyWrite(isolated,command,{...context,uid:'unapproved'}).action,'deny');
    assert.deepEqual((await stageRef.get()).val(),persisted);

    await stageRef.child('personal/uidA/stickyNotes/noteShared/content/format').remove();
    const damaged=(await stageRef.get()).val();
    const mismatch=verifySyntheticPersistedRoundTripV582(
      stickyBaseline,stickyIdentity,damaged,unchanged,options);
    assert.equal(mismatch.reason,'persisted-draft-mismatch');
    assert.equal(mismatch.persistedRoundTripVerified,false);
    noPrivateFields(mismatch);
    await sourceRef.child('personalStickyNotes/u_e881b7e593a141/noteShared/content/text').set('Changed in isolated drill');
    const changed=(await sourceRef.get()).val();
    const concurrent=verifySyntheticPersistedRoundTripV582(
      stickyBaseline,stickyIdentity,persisted,changed,options);
    assert.equal(concurrent.reason,'source-changed-during-staging');
    assert.equal(concurrent.persistedRoundTripVerified,false);
    noPrivateFields(concurrent);
  } finally {
    await stageRef.set(priorPersisted);
    await sourceRef.set(before);
  }
  assert.deepEqual((await stageRef.get()).val(),prior);
  assert.deepEqual((await sourceRef.get()).val(),before);
  console.log('ORIGIN_SYNTHETIC_STICKY_MIGRATION_ROUNDTRIP_PASSED: localhost only');

  // Current Classic field names and optional private sections. Exercise the
  // real board dispatcher against actual SDK leaf reads, with a separate
  // synthetic scope fixture (not an authenticated or production cutover).
  for(const sparse of [false,true]){
    const current=syntheticCurrentSchemaRoomV582();
    current.tasks.taskA.status='\u696d\u8005\u78ba\u8a8d\u4e2d';
    current.meta.statusesByUser={'\u8077\u54e1A':[current.tasks.taskA.status,'Unused A','\u5b8c\u4e86'],'\u8077\u54e1B':['Unused B','\u5b8c\u4e86']};
    current.meta.statuses=[current.tasks.taskA.status,'\u5b8c\u4e86'];
    if(sparse){
      delete current.workflowV152.inbox['\u8077\u54e1A'];
      delete current.workflowV148.reminders['\u8077\u54e1B'];
      current.workflowV148={reminders:current.workflowV148.reminders};
      current.workflowV152={inbox:current.workflowV152.inbox};
    }
    await sourceRef.set(current);
    try{
      const baseline=(await sourceRef.get()).val();assert.deepEqual(baseline,current);
      const prepared=prepareSyntheticLosslessDraftV582(baseline,identity,options);
      assert.equal(prepared.report.reason,'emulator-projection-only');
      assert.ok(prepared.draft);
      await stageRef.set(prepared.draft);
      const persisted=(await stageRef.get()).val();assert.deepEqual(persisted,prepared.draft);
      assert.equal(verifySyntheticPersistedRoundTripV582(baseline,identity,persisted,(await sourceRef.get()).val(),options).persistedRoundTripVerified,true);
      assert.deepEqual(persisted.personal.uidA.statusSettings,{ownerUid:'uidA',statuses:baseline.meta.statusesByUser['\u8077\u54e1A']});
      assert.deepEqual(persisted.personal.uidB.statusSettings,{ownerUid:'uidB',statuses:baseline.meta.statusesByUser['\u8077\u54e1B']});
      assert.equal(prepared.report.statusSettings.eligibleOwners,2);
      assert.equal(prepared.report.statusSettings.blockedOwners,0);
      if(sparse){
        assert.deepEqual(Object.keys(persisted.personal.uidA).sort(),['reminders','statusSettings','todos']);
        assert.deepEqual(Object.keys(persisted.personal.uidB).sort(),['inbox','statusSettings','todos']);
        assert.equal(Object.hasOwn(persisted.internal,'workflowV148Rest'),false);
        assert.equal(Object.hasOwn(persisted.internal,'workflowV152Rest'),false);
      }
      for(const uid of ['uidA','uidB']){
        const a=uid==='uidA',origin='http://127.0.0.1:54321';
        const scope={uid,roomId:options.targetRoomId,role:a?'editor':'viewer',displayName:a?'\u8077\u54e1A':'\u8077\u54e1B',canWriteShared:a};
        const base='roomsV2/'+options.targetRoomId,paths=[];
        const allowed=[...['tasks','schedules','knowledge','businessMemos','taskStarts'].map(k=>base+'/shared/'+k),...['todos','stickyNotes','inbox','reminders'].map(k=>base+'/personal/'+uid+'/'+k)];
        const response=await dispatchFormalPreviewRequest({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic-token',hasBody:false},{
          now:()=>1796263200000,inspect:async()=>({status:'bound',session:scope}),
          readCollection:async path=>{assert.ok(allowed.includes(path));paths.push(path);return (await db.ref(path).get()).val();}
        });
        assert.equal(response.code,200);
        assert.deepEqual(paths.sort(),allowed.sort());
        const b=JSON.parse(response.body).board;
        assert.deepEqual(b.tasks.map(x=>x.id).sort(),['taskA','taskB']);
        assert.equal(b.tasks.find(x=>x.id==='taskA').readOnlyStatus,'\u696d\u8005\u78ba\u8a8d\u4e2d');
        assert.deepEqual(persisted.internal.meta,baseline.meta);
        const settingReads=[];
        const settingResponse=await dispatchFormalPreviewRequest({method:'POST',pathname:'/formal/status-settings',origin,originHeader:origin,authorizationHeader:'Bearer synthetic-token'},{inspect:async()=>({status:'bound',session:scope}),readCollection:async path=>{assert.equal(path,base+'/personal/'+uid+'/statusSettings');settingReads.push(path);return (await db.ref(path).get()).val();}});
        assert.equal(settingResponse.code,200);
        assert.deepEqual(settingReads,[base+'/personal/'+uid+'/statusSettings']);
        assert.deepEqual(JSON.parse(settingResponse.body),{status:'ok',scope,settings:{statuses:baseline.meta.statusesByUser[a?'\u8077\u54e1A':'\u8077\u54e1B']}});
        assert.deepEqual(b.schedules,[{id:'scheduleA',title:'Synthetic current schedule',startAt:'2026-11-25T05:00:00.000Z',endAt:'2026-11-25T06:00:00.000Z'}]);
        assert.deepEqual(b.knowledge,[{id:'knowledgeA',title:'Synthetic current knowledge'}]);
        assert.deepEqual(b.businessMemos.map(x=>x.id).sort(),['memoA','memoB']);
        assert.deepEqual(b.taskStarts.slice().sort((x,y)=>x.id.localeCompare(y.id)),[{id:'taskA',date:'2026-11-20'},{id:'taskB',date:''}]);
        assert.deepEqual(b.todos.map(x=>x.id),[a?'todoA':'todoB']);
        assert.deepEqual(b.inbox,sparse&&a?[]:[{id:a?'eventA':'eventB',taskId:a?'taskA':'taskB',title:a?'Synthetic notice A':'Synthetic notice B',read:!a}]);
        assert.deepEqual(b.reminders,sparse&&!a?[]:[{id:a?'taskA':'taskB',at:a?1795575600000:1795579200000,note:a?'Synthetic reminder A':'Synthetic reminder B'}]);
        assert.equal(b.tasks.some(x=>Object.hasOwn(x,'lifecycleStatus')),false);
        assert.equal(Object.hasOwn(b,'knowledgePreviewAvailable'),false);
        const output=JSON.stringify(b);
        for(const value of [a?'todoB':'todoA',a?'eventB':'eventA',a?'Synthetic reminder B':'Synthetic reminder A','Private synthetic body A','Private synthetic body B','ownerUid','recurrenceSeriesId','statusesByUser','statusSettings','Unused A','Unused B'])assert.equal(output.includes(value),false);
      }
      assert.deepEqual((await sourceRef.get()).val(),baseline);
      assert.deepEqual((await stageRef.get()).val(),persisted);
    }finally{
      await stageRef.set(priorPersisted);
      await sourceRef.set(before);
    }
    assert.deepEqual((await stageRef.get()).val(),prior);
    assert.deepEqual((await sourceRef.get()).val(),before);
  }
  console.log('ORIGIN_SYNTHETIC_MIGRATED_BOARD_READ_PASSED: localhost only');

  async function verifyOrdinaryMutationPersistence(){
    // Exercise planner candidates through real SDK persistence/readback. This
    // is not the authenticated HTTP write service or a production transaction.
    const ordinarySource=syntheticOrdinaryMutationRoomV582();
    await sourceRef.set(ordinarySource);
    try{
      const baseline=(await sourceRef.get()).val();
      assert.deepEqual(baseline,ordinarySource);
      const prepared=prepareSyntheticLosslessDraftV582(baseline,identity,options);
      assert.equal(prepared.report.reason,'emulator-projection-only');
      await stageRef.set(prepared.draft);
      const persisted=(await stageRef.get()).val();
      assert.equal(verifySyntheticPersistedRoundTripV582(baseline,identity,persisted,(await sourceRef.get()).val(),options).persistedRoundTripVerified,true);
      assert.equal(Object.hasOwn(persisted,'operations'),false);
      assert.equal(Object.hasOwn(persisted,'access'),false);
      const authorized=structuredClone(persisted);
      authorized.access={members:{uidA:'editor',uidB:'viewer'}};
      authorized.internal.identities={uidA:{approved:true,displayName:'\u8077\u54e1A'},uidB:{approved:true,displayName:'\u8077\u54e1B'}};
      await stageRef.set(authorized);
      let current=(await stageRef.get()).val();
      assert.deepEqual(current,authorized);
      const actor={uid:'uidA',roomId:options.targetRoomId,now:1796263200000};
      const finish={kind:'status',requestId:'finishOrdinaryImported',taskKey:'ordinaryLegacy',expectedRevision:0,status:'\u5b8c\u4e86',completedMemo:'Verified synthetic completion'};
      const reopen={...finish,requestId:'reopenOrdinaryImported',expectedRevision:1,status:'\u5bfe\u5fdc\u4e2d',completedMemo:''};
      const edit={kind:'update',requestId:'editOrdinarySchedule',scheduleId:'ordinarySchedule',expectedRevision:0,title:'Edited ordinary schedule',startAt:'2026-11-25T05:00:00.000Z',endAt:'2026-11-25T06:00:00.000Z',location:'Synthetic location',memo:'Updated memo'};
      async function apply(planner,command,context,ack){
        assert.equal(planner(current,command,{...context,uid:'uidB'}).action,'deny');
        const result=planner(current,command,context);
        assert.equal(result.action,'commit',result.reason);
        await stageRef.set(result.room);
        current=(await stageRef.get()).val();
        assert.deepEqual(current,result.room);
        assert.deepEqual(planner(current,command,context),{action:'replayed',...ack});
        assert.equal(planner(current,{...command,requestId:'stale'+command.requestId},context).action,'deny');
        assert.deepEqual((await stageRef.get()).val(),current);
        assert.deepEqual((await sourceRef.get()).val(),baseline);
        assert.deepEqual(current.personal,persisted.personal);
        assert.deepEqual(current.shared.knowledge,persisted.shared.knowledge);
      }
      await apply(planStagedTaskLifecycle,finish,actor,{taskKey:'ordinaryLegacy',revision:1});
      assert.equal(current.shared.tasks.ordinaryLegacy.completedAt,actor.now);
      assert.equal(current.shared.tasks.ordinaryLegacy.completedMemo,finish.completedMemo);
      assert.deepEqual(current.shared.schedules,persisted.shared.schedules);
      await apply(planStagedTaskLifecycle,reopen,{...actor,now:actor.now+10},{taskKey:'ordinaryLegacy',revision:2});
      const task=current.shared.tasks.ordinaryLegacy;
      assert.equal(task.completedAt,0);
      assert.equal(task.completedMemo,'');
      assert.deepEqual(task.recurrenceRule,persisted.shared.tasks.ordinaryLegacy.recurrenceRule);
      assert.deepEqual(task.history.slice(0,-2),persisted.shared.tasks.ordinaryLegacy.history);
      assert.deepEqual(task.futureExtension,persisted.shared.tasks.ordinaryLegacy.futureExtension);
      assert.deepEqual(planStagedTaskLifecycle(current,finish,actor),{action:'replayed',taskKey:'ordinaryLegacy',revision:1});
      const tasksBeforeEdit=structuredClone(current.shared.tasks);
      await apply(planStagedScheduleWrite,edit,{...actor,now:actor.now+20},{scheduleId:'ordinarySchedule',revision:1});
      assert.deepEqual(current.shared.tasks,tasksBeforeEdit);
      assert.equal(current.shared.schedules.ordinarySchedule.relatedTaskId,'ordinaryLegacy');
      assert.equal(current.shared.schedules.ordinarySchedule.createdAt,persisted.shared.schedules.ordinarySchedule.createdAt);
      assert.equal(planStagedTaskLifecycle(current,{kind:'delete',requestId:'deleteOldTask',taskKey:'ordinaryLegacy',expectedRevision:2},actor).action,'deny');
      assert.equal(planStagedScheduleWrite(current,{kind:'delete',requestId:'deleteOldSchedule',scheduleId:'ordinarySchedule',expectedRevision:1},actor).action,'deny');
      for(const uid of ['uidA','uidB']){
        const a=uid==='uidA',origin='http://127.0.0.1:54321';
        const scope={uid,roomId:options.targetRoomId,role:a?'editor':'viewer',displayName:authorized.internal.identities[uid].displayName,canWriteShared:a};
        const base='roomsV2/'+options.targetRoomId;
        const allowed=[...['tasks','schedules','knowledge','businessMemos','taskStarts'].map(k=>base+'/shared/'+k),...['todos','stickyNotes','inbox','reminders'].map(k=>base+'/personal/'+uid+'/'+k)];
        const response=await dispatchFormalPreviewRequest({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic-token',hasBody:false},{now:()=>actor.now,inspect:async()=>({status:'bound',session:scope}),readCollection:async path=>{assert.ok(allowed.includes(path));return (await db.ref(path).get()).val();}});
        assert.equal(response.code,200);
        const b=JSON.parse(response.body).board,t=b.tasks.find(x=>x.id==='ordinaryLegacy'),s=b.schedules.find(x=>x.id==='ordinarySchedule');
        assert.equal(t.revision,2);
        assert.equal(t.lifecycleStatus,reopen.status);
        assert.equal(s.title,edit.title);
        if(a){assert.equal(s.editor.revision,1);assert.equal(s.editor.relatedTaskId,'ordinaryLegacy');assert.equal(s.editor.memo,edit.memo);}
        else assert.equal(Object.hasOwn(s,'editor'),false);
        assert.deepEqual(b.todos.map(x=>x.id),[a?'todoA':'todoB']);
      }
      assert.deepEqual((await stageRef.get()).val(),current);
      assert.deepEqual((await sourceRef.get()).val(),baseline);
    }finally{
      await stageRef.set(priorPersisted);
      await sourceRef.set(before);
    }
    assert.deepEqual((await stageRef.get()).val(),prior);
    assert.deepEqual((await sourceRef.get()).val(),before);
    console.log('ORIGIN_SYNTHETIC_MIGRATED_ORDINARY_MUTATIONS_PASSED: localhost only');
  }
  await verifyOrdinaryMutationPersistence();
} finally {
  try { await stageRef.remove(); } finally { await sourceRef.remove(); }
  await deleteApp(app);
}
