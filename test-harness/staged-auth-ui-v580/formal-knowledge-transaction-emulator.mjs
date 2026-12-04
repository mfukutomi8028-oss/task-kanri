// Called only by the loopback formal-write-emulator harness. Separate room;
// actual Firebase Admin Auth/RTDB transaction, no HTTP/UI or production data.
import assert from 'node:assert/strict';
import {getDatabase} from 'firebase-admin/database';
import {handleRoomTaskLifecycle,handleRoomScheduleWrite,handleRoomKnowledgeWrite,handleRoomTaskDeletionV2} from '../../security/room-promotion-request-v572.mjs';
import {reviewStagedTaskDeletionV2} from '../../security/staged-task-lifecycle.mjs';
import {withSyntheticRoomBackup} from '../staged-room-backup-proof.mjs';
import {DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../../security/firebase-admin-staging-v573.mjs';

export async function verifyFormalKnowledgeTransaction({app,service,alice,bob}){
 if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001'||app?.options?.projectId!==DEMO_PROJECT_V573||app?.options?.databaseURL!==DEMO_DB_URL_V573||service?.expectedProjectId!==DEMO_PROJECT_V573)throw Error('Local demo emulators required');
 const roomId='room-knowledge-transaction',room=getDatabase(app).ref('roomsV2/'+roomId);
 const read=async()=>(await room.get()).val();
 assert.equal(await read(),null,'isolated knowledge transaction room must not exist');
 const scope={uid:'alice',roomId,role:'editor',displayName:'Knowledge editor',canWriteShared:true};
 const run=(handler,intent,authorizationHeader=alice,adapter=service)=>handler({authorizationHeader,roomId,intent},adapter);
 const base={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:scope.displayName},bob:{approved:true,displayName:'Knowledge viewer'}}},shared:{},personal:{bob:{todos:{keep:{title:'Synthetic private record'}}}},operations:{}};
 try{
  await room.set(base);
  const task=await run(handleRoomTaskLifecycle,{kind:'create',requestId:'mixedTask',title:'Synthetic mixed task',description:'Synthetic body'});assert.equal(task.status,'applied');const {taskKey}=task;
  const event={title:'Synthetic retained schedule',startAt:'2027-02-01T00:00:00.000Z',endAt:'2027-02-01T01:00:00.000Z',location:'Demo',memo:'Keep memo'};
  const made=await run(handleRoomScheduleWrite,{kind:'create',requestId:'mixedSchedule',...event,relation:{taskId:taskKey,expectedTaskRevision:1}});assert.equal(made.status,'applied');const {scheduleId}=made;
  const values={title:'Synthetic knowledge',summary:'Synthetic summary',symptom:'Issue',action:'Fix',checkpoint:''};
  const create={kind:'create',requestId:'mixedKnowledge',taskKey,expectedTaskRevision:1,values};
  assert.deepEqual(await run(handleRoomKnowledgeWrite,create,bob),{status:'forbidden'});
  const created=await run(handleRoomKnowledgeWrite,create);assert.equal(created.status,'applied');const {knowledgeId}=created;
  assert.deepEqual(created,{status:'applied',taskKey,taskRevision:2,knowledgeId,knowledgeRevision:1});
  const edit={kind:'edit',requestId:'mixedEdit',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1,values:{...values,action:'Updated'}};
  assert.deepEqual(await run(handleRoomKnowledgeWrite,edit),{status:'applied',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:2});
  const unlink={kind:'unlink',requestId:'mixedUnlink',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:2};
  assert.deepEqual(await run(handleRoomKnowledgeWrite,unlink),{status:'applied',taskKey,taskRevision:4,knowledgeId,knowledgeRevision:3});
  const recreate={...create,requestId:'mixedRecreate',expectedTaskRevision:4,values:{...values,title:'Synthetic replacement'}};
  const replacement=await run(handleRoomKnowledgeWrite,recreate);assert.equal(replacement.status,'applied');assert.equal(replacement.taskRevision,5);assert.notEqual(replacement.knowledgeId,knowledgeId);
  const before=await read(),plain={kind:'delete',requestId:'mixedDelete',taskKey,expectedRevision:5};
  const review=reviewStagedTaskDeletionV2(before,plain,scope,service.now());assert.equal(review.status,'eligible',JSON.stringify(review));
  assert.deepEqual(review.knowledge,[{id:replacement.knowledgeId,title:recreate.values.title,revision:1}]);assert.deepEqual(await read(),before);
  const approved={...plain,effectsApproval:review.confirmation};
  assert.deepEqual(await run(handleRoomTaskDeletionV2,approved,bob),{status:'forbidden'});
  assert.deepEqual(await run(handleRoomTaskLifecycle,approved),{status:'invalid-request'});
  await room.child('access/members/alice').set('viewer');
  const revoked=await read();assert.deepEqual(await run(handleRoomTaskDeletionV2,approved),{status:'forbidden'});assert.deepEqual(await read(),revoked);
  await room.child('access/members/alice').set('editor');assert.deepEqual(await read(),before);
  // Actual competing SDK write before entering the real deletion transaction.
  let races=0;
  const competing={...service,async transactRoom(id,update){
   const result=await run(handleRoomScheduleWrite,{kind:'update',requestId:'mixedCompetingEdit',scheduleId,expectedRevision:1,...event,memo:'Competing edit'},alice,service);
   assert.deepEqual(result,{status:'applied',scheduleId,revision:2});races++;return service.transactRoom(id,update);
  }};
  assert.deepEqual(await run(handleRoomTaskDeletionV2,approved,alice,competing),{status:'conflict'});assert.equal(races,1);
  const raced=await read();assert.deepEqual(raced.shared.tasks,before.shared.tasks);assert.deepEqual(raced.shared.knowledge,before.shared.knowledge);assert.equal(raced.shared.schedules[scheduleId].relatedTaskId,taskKey);assert.equal(raced.shared.schedules[scheduleId].memo,'Competing edit');
  const refreshed=reviewStagedTaskDeletionV2(raced,plain,scope,service.now());assert.equal(refreshed.status,'eligible');assert.notEqual(refreshed.confirmation,review.confirmation);
  // Exercise the opt-in capacity policy against the actual demo RTDB
  // transaction adapter. The synthetic padding belongs to this isolated room
  // only; its existing finally removes the room even on test failure.
  const guarded={...service,capacityHeadroomPreview:true};
  const padded={...raced,internal:{...raced.internal,syntheticHeadroomPadding:''}};
  const used=Buffer.byteLength(JSON.stringify(padded),'utf8');assert.ok(used<1800000);
  await room.child('internal/syntheticHeadroomPadding').set('x'.repeat(1800000-used));
  const pressure=await read();assert.equal(Buffer.byteLength(JSON.stringify(pressure),'utf8'),1800000);
  const extra={kind:'create',requestId:'headroomTask',title:'Synthetic blocked task',description:'Synthetic body'};
  assert.deepEqual(await run(handleRoomTaskLifecycle,extra,alice,guarded),{status:'conflict'});
  assert.deepEqual(await read(),pressure);
  const pressureReview=reviewStagedTaskDeletionV2(pressure,plain,scope,service.now());assert.equal(pressureReview.status,'eligible');assert.equal(pressureReview.confirmation,refreshed.confirmation);
  const final={...plain,effectsApproval:pressureReview.confirmation};let committed=0;
  const lost={...guarded,async transactRoom(id,update){const result=await service.transactRoom(id,update);assert.equal(result.committed,true);committed++;throw Error('Synthetic post-commit ACK loss');}};
  assert.deepEqual(await run(handleRoomTaskDeletionV2,final,alice,lost),{status:'indeterminate',retrySameRequestId:true});assert.equal(committed,1);
  const after=await read();assert.equal(after.shared.tasks?.[taskKey],undefined);assert.equal(after.shared.knowledge?.[replacement.knowledgeId],undefined);assert.equal(after.shared.knowledge?.[knowledgeId],undefined);
  assert.equal(after.shared.schedules[scheduleId].relatedTaskId,'');assert.equal(after.shared.schedules[scheduleId].revision,3);assert.equal(after.shared.schedules[scheduleId].memo,'Competing edit');assert.deepEqual(after.personal,before.personal);assert.equal(after.operations.taskLifecycleTombstones[taskKey],7);
  assert.deepEqual(await run(handleRoomTaskDeletionV2,final,alice,guarded),{status:'already-applied',taskKey,revision:7});
  assert.equal(after.internal.syntheticHeadroomPadding,pressure.internal.syntheticHeadroomPadding);
  console.log('FORMAL_ORIGIN_ROOM_HEADROOM_EMULATOR_PASSED: demo only');
  assert.deepEqual(await run(handleRoomKnowledgeWrite,create),{status:'already-applied',taskKey,taskRevision:2,knowledgeId,knowledgeRevision:1});
  assert.deepEqual(await run(handleRoomKnowledgeWrite,edit),{status:'already-applied',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:2});
  assert.deepEqual(await run(handleRoomKnowledgeWrite,unlink),{status:'already-applied',taskKey,taskRevision:4,knowledgeId,knowledgeRevision:3});
  assert.deepEqual(await run(handleRoomKnowledgeWrite,recreate),{...replacement,status:'already-applied'});assert.deepEqual(await read(),after);
  // Drill only on this existing fixed synthetic room, after its real SDK
  // deletion and durable receipt replays have succeeded. The verified file
  // contains the entire snapshot, including all private/authorization and
  // operation branches; never restore a hand-picked shared-data projection.
  await withSyntheticRoomBackup(after,async readBackup=>{
   assert.deepEqual(readBackup(),after);
   assert.deepEqual(await read(),after);
   await room.remove();assert.equal(await read(),null);
   await room.set(readBackup());
   assert.deepEqual(await read(),after);
   assert.deepEqual(await run(handleRoomTaskDeletionV2,final,alice,guarded),{status:'already-applied',taskKey,revision:7});
   assert.deepEqual(await run(handleRoomKnowledgeWrite,create),{status:'already-applied',taskKey,taskRevision:2,knowledgeId,knowledgeRevision:1});
   assert.deepEqual(await run(handleRoomKnowledgeWrite,edit),{status:'already-applied',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:2});
   assert.deepEqual(await run(handleRoomKnowledgeWrite,unlink),{status:'already-applied',taskKey,taskRevision:4,knowledgeId,knowledgeRevision:3});
   assert.deepEqual(await run(handleRoomKnowledgeWrite,recreate),{...replacement,status:'already-applied'});
   assert.deepEqual(await run(handleRoomKnowledgeWrite,{...create,requestId:'newAfterRestore',expectedTaskRevision:7}),{status:'conflict'});
   assert.deepEqual(await read(),after);
  });
  console.log('FORMAL_ORIGIN_ROOM_BACKUP_RESTORE_EMULATOR_PASSED: demo only');
  const child=Object.keys(after.operations.scheduleWrites.alice).find(k=>k.startsWith('taskUnlink_'));assert.ok(child);await room.child('operations/scheduleWrites/alice/'+child).remove();
  const corrupt=await read();assert.deepEqual(await run(handleRoomKnowledgeWrite,recreate),{status:'conflict'});assert.deepEqual(await run(handleRoomTaskDeletionV2,final),{status:'conflict'});assert.deepEqual(await read(),corrupt);
  console.log('FORMAL_ORIGIN_KNOWLEDGE_MIXED_TRANSACTION_EMULATOR_PASSED: demo only');
 }finally{await room.remove();}
 assert.equal(await read(),null,'isolated room cleanup');
}

// Real HTTP route coverage through the opt-in formal loopback server. The
// existing harness owns room-a; preserve its synthetic baseline on exit.
export async function verifyFormalKnowledgeHttp({room,send,alice,bob}){
 if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001')throw Error('Local demo emulators required');
 const before=(await room.get()).val();
 try{
  const task=await send('task-lifecycle',alice,{kind:'create',requestId:'httpMixedTask',title:'Synthetic HTTP task',description:'Task body not projected'},200),taskKey=task.taskKey;
  const event={title:'Synthetic HTTP retained schedule',startAt:'2027-02-02T00:00:00.000Z',endAt:'2027-02-02T01:00:00.000Z',location:'Demo',memo:'Schedule body not projected'};
  const scheduleCommand={kind:'create',requestId:'httpMixedSchedule',...event,relation:{taskId:taskKey,expectedTaskRevision:1}};
  // The seeded legacy sample has no reviewed assignee/time format. Preserve
  // the real safety refusal, then isolate just that synthetic fixture.
  const sample=room.child('shared/schedules/sample-schedule'),sampleRow=(await sample.get()).val();
  assert.deepEqual(sampleRow,{id:'sample-schedule',title:'\u67b6\u7a7a\u306e\u4e88\u5b9a',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00',revision:1});
  const withLegacy=(await room.get()).val();
  assert.deepEqual(await send('schedule-write',alice,scheduleCommand,409),{status:'conflict'});
  assert.deepEqual((await room.get()).val(),withLegacy);
  await sample.remove(); // The existing finally restores the whole synthetic baseline.
  const schedule=await send('schedule-write',alice,scheduleCommand,200),scheduleId=schedule.scheduleId;
  const values={title:'Synthetic HTTP knowledge',summary:'Knowledge body not projected',symptom:'Issue',action:'Fix',checkpoint:''};
  const create={kind:'create',requestId:'httpMixedKnowledge',taskKey,expectedTaskRevision:1,values};
  assert.deepEqual(await send('knowledge-write',bob,create,403),{status:'forbidden'});
  const knowledge=await send('knowledge-write',alice,create,200),knowledgeId=knowledge.knowledgeId;
  assert.deepEqual(knowledge,{status:'applied',taskKey,taskRevision:2,knowledgeId,knowledgeRevision:1});
  // Selected editor detail stays outside the ordinary title-only board.
  const query={taskKey,expectedTaskRevision:2},detailBefore=(await room.get()).val();
  const editorBoard=(await send('board',alice,undefined,200)).board;
  const viewerBoard=(await send('board',bob,undefined,200)).board;
  assert.equal(editorBoard.knowledgePreviewAvailable,true);
  assert.equal(Object.hasOwn(viewerBoard,'knowledgePreviewAvailable'),false);
  for(const board of [editorBoard,viewerBoard])assert.deepEqual(board.knowledge.find(row=>row.id===knowledgeId),{id:knowledgeId,title:values.title});
  assert.deepEqual(await send('knowledge-detail',bob,query,403),{status:'forbidden'});
  assert.deepEqual(await send('knowledge-detail',alice,{...query,expectedTaskRevision:1},409),{status:'conflict'});
  const detail=await send('knowledge-detail',alice,query,200);
  assert.equal(detail.status,'ok');
  assert.deepEqual(detail.detail,{taskKey,taskRevision:2,knowledge:{id:knowledgeId,revision:1,values},actions:['edit','unlink']});
  assert.deepEqual((await room.get()).val(),detailBefore);
  console.log('FORMAL_ORIGIN_KNOWLEDGE_DETAIL_HTTP_EMULATOR_PASSED: demo only');
  const plain={kind:'delete',requestId:'httpMixedDelete',taskKey,expectedRevision:2};
  const saved=(await room.get()).val();
  assert.deepEqual(await send('task-delete-review-v2',bob,plain,403),{status:'forbidden'});
  const review=await send('task-delete-review-v2',alice,plain,200);assert.equal(review.status,'ok');
  assert.deepEqual(review.review.knowledge,[{id:knowledgeId,title:values.title,revision:1}]);
  assert.deepEqual(review.review.schedules,[{id:scheduleId,title:event.title,startAt:event.startAt,endAt:event.endAt,revision:1}]);
  assert.equal(JSON.stringify(review).includes('not projected'),false);assert.deepEqual((await room.get()).val(),saved);
  const approved={...plain,effectsApproval:review.review.confirmation};
  assert.deepEqual(await send('task-lifecycle',alice,approved,400),{status:'invalid-request'});
  assert.deepEqual(await send('task-delete-v2',bob,approved,403),{status:'forbidden'});
  assert.deepEqual(await send('task-delete-v2',alice,approved,200),{status:'applied',taskKey,revision:4});
  const after=(await room.get()).val();assert.equal(after.shared.tasks[taskKey],undefined);assert.equal(after.shared.knowledge[knowledgeId],undefined);
  assert.equal(after.shared.schedules[scheduleId].relatedTaskId,'');assert.equal(after.shared.schedules[scheduleId].revision,2);assert.deepEqual(after.personal,before.personal);
  assert.deepEqual(await send('task-delete-v2',alice,approved,200),{status:'already-applied',taskKey,revision:4});
  assert.deepEqual(await send('knowledge-write',alice,create,200),{...knowledge,status:'already-applied'});assert.deepEqual((await room.get()).val(),after);
 }finally{await room.set(before);}
 assert.deepEqual((await room.get()).val(),before);
 console.log('FORMAL_ORIGIN_KNOWLEDGE_MIXED_HTTP_EMULATOR_PASSED: demo only');
}
