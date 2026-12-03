// Ver.573: real Admin Auth+RTDB SDK against two local Emulators only.
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { createFormalMessagingAccess, readApprovedMessagingActor } from '../security/messaging-authorization.mjs';
import { createFirebaseMessagingDeviceAdmin } from '../security/messaging-device-admin.mjs';
import { handleRoomTodoPromotionV572, handleRoomTaskEditV578, handlePersonalTodoWrite, handlePersonalStickyWrite } from '../security/room-promotion-request-v572.mjs';
import { auditLegacyRoomForV574 } from '../security/legacy-room-schema-audit-v574.mjs';
import { evaluateLosslessSchemaV576 } from '../security/classic-lossless-schema-v576.mjs';
import { handlePromotionHttpV574, PROMOTION_ROUTE_V574, PROMOTION_SCHEMA_V574 } from '../security/room-promotion-api-v574.mjs';
import { inspectStagedIdentityV579, planStagedAuthChangeV579 } from '../security/staged-identity-session-v579.mjs';
import { createDemoAdminServiceV573, DEMO_PROJECT_V573, DEMO_DB_URL_V573 }
  from '../security/firebase-admin-staging-v573.mjs';

const authHost = '127.0.0.1:9099', dbHost = '127.0.0.1:9001';
if ((process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST !== authHost)
  || (process.env.FIREBASE_DATABASE_EMULATOR_HOST && process.env.FIREBASE_DATABASE_EMULATOR_HOST !== dbHost)) {
  throw Error('不正なエミュレータ接続先');
}
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
process.env.FIREBASE_DATABASE_EMULATOR_HOST = dbHost;
const app = initializeApp({ projectId: DEMO_PROJECT_V573, databaseURL: DEMO_DB_URL_V573 },
  'task-kanri-v573-demo');
try {
  const auth = getAuth(app), database = getDatabase(app);
  const service = createDemoAdminServiceV573(app);
  const email = 'alice@example.invalid', password = 'V573-Only-Demo!123';
  await auth.createUser({ uid: 'alice', email, password, emailVerified: true });
  await auth.createUser({ uid: 'bob', email: 'bob@example.invalid', password: 'V579-Demo-Only!123', emailVerified: true });
  const signIn = await fetch(
    'http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',
    { method: 'POST', headers: { 'content-type':'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken:true }) });
  assert.equal(signIn.ok, true);
  const signedIn = await signIn.json();
  assert.equal(signedIn.localId, 'alice');
  assert.equal(typeof signedIn.idToken, 'string');
  await database.ref('roomsV2/room-a').set({
    access: { members: { alice: 'editor', bob: 'viewer' } },
    internal: { identities: { alice: { displayName: '職員A', approved: true },
      bob: { displayName: '職員B', approved: true } } },
    shared: { tasks: { existing: { title:'既存の共有タスク',revision:1 } } },
    personal: { alice: { todos: { todo1: {
      id:'todo1',ownerUid:'alice',text:'依頼',revision:1,completed:false
    } } } }
  });
  await database.ref('roomsV2/room-b').set({
    access: { members: { bob:'editor' } }, shared: { tasks:{ another:{title:'別室',revision:1} } }
  });
  // Synthetic Classic room only: proof that the audit never writes a target.
  const legacyRef=database.ref('rooms/test-v575-audit');
  await legacyRef.set({
    tasks:{taskA:{id:'taskA',title:'架空タスク',revision:1,
      assignee:'テスト利用者',history:[{text:'履歴'}],nextRecurringTaskId:'taskB'},
      taskB:{id:'taskB',title:'次回タスク',revision:1,recurringParentId:'taskA'}},
    todos:{todoA:{id:'todoA',owner:'テスト利用者',text:'確認',revision:2}},
    schedules:{scheduleA:{id:'scheduleA',relatedTaskId:'taskA',revision:1}},
    knowledge:{knowledgeA:{taskId:'taskA'}},
    workflowV152:{inbox:{testUser:{notificationA:{taskId:'taskA'}}}},
    meta:{users:['テスト利用者']}
  });
  const beforeAudit=(await legacyRef.once('value')).val();
  const auditResult=auditLegacyRoomForV574(beforeAudit);
  assert.equal(auditResult.result,'NO_GO');
  assert.equal(auditResult.relations.tasks.recurrenceLinks,2);
  assert.equal(auditResult.relations.schedules.taskLinks,1);
  assert.equal(auditResult.relations.workflow.inboxEvents,1);
  assert.equal(JSON.stringify(auditResult).includes('テスト利用者'),false);
  assert.deepEqual((await legacyRef.once('value')).val(),beforeAudit);
  const draft=evaluateLosslessSchemaV576(beforeAudit,{
    'テスト利用者':'alice','testUser':'bob'
  });
  assert.equal(draft.result,'NO_GO');
  assert.equal(draft.reason,'pending-production-design');
  assert.equal(draft.roundTripVerified,true);
  assert.equal(JSON.stringify(draft).includes('テスト利用者'),false);
  assert.deepEqual((await legacyRef.once('value')).val(),beforeAudit);
  assert.equal((await database.ref('roomsV2/test-v575-audit').once('value')).exists(),false);

  // Ver.579: real Auth login -> existing token validator -> Admin-only
  // approved UID/legacy name mapping, all on local demo emulators.
  const accountA = await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a'
  },service);
  assert.equal(accountA.status,'bound');
  assert.deepEqual(accountA.session,{
    uid:'alice',roomId:'room-a',displayName:'職員A',
    role:'editor',canWriteShared:true
  });
  assert.equal(accountA.productionReady,false);
  const attemptedImpersonation=await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a',
    targetDisplayName:'職員B'
  },service);
  assert.equal(attemptedImpersonation.status,'reauthentication-required');
  assert.equal(attemptedImpersonation.session,undefined);

  const loginB=await fetch('http://'+authHost+
    '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({email:'bob@example.invalid',password:'V579-Demo-Only!123',returnSecureToken:true})
  });
  assert.equal(loginB.ok,true);
  const signedInB=await loginB.json();
  const accountB=await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedInB.idToken,roomId:'room-a',
    targetDisplayName:'職員B'
  },service);
  assert.equal(accountB.status,'bound');
  assert.equal(accountB.session.canWriteShared,false,'viewer must remain read-only');
  assert.equal((await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedInB.idToken,roomId:'room-a',
    targetDisplayName:'職員A'
  },service)).status,'reauthentication-required');
  assert.equal(planStagedAuthChangeV579({
    previousSession:accountA.session,nextUid:'bob',nextRoomId:'room-a'
  }).clearPrivateState,true);
  assert.equal((await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-b'
  },service)).status,'forbidden');

  const bindingBefore=(await database.ref('roomsV2/room-a/internal/identities/alice').get()).val();
  await database.ref('roomsV2/room-a/internal/identities/alice/approved').set(false);
  assert.equal((await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a'
  },service)).status,'forbidden');
  await database.ref('roomsV2/room-a/internal/identities/alice').set(bindingBefore);
  await database.ref('roomsV2/room-a/internal/identities/bob/displayName').set('職員A');
  assert.equal((await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a'
  },service)).status,'forbidden','duplicate names need manual approval');
  await database.ref('roomsV2/room-a/internal/identities/bob/displayName').set('職員B');
  assert.equal((await inspectStagedIdentityV579({
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a'
  },service)).status,'bound');
  const request = { authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a',
    intent: { todoId:'todo1',expectedRevision:1,requestId:'operationA',
      title:'Admin SDKの試験',description:'トランザクション' } };
  const first = await handleRoomTodoPromotionV572(request, service);
  assert.equal(first.status,'created','Admin RTDB transaction must commit');
  assert.match(first.taskId,/^task_[0-9a-f]{32}$/);
  assert.deepEqual(await handleRoomTodoPromotionV572(request,service),
    {status:'already-applied',taskId:first.taskId});
  const data = (await database.ref('roomsV2/room-a').once('value')).val();
  assert.equal(data.personal.alice.todos.todo1.revision,2);
  assert.equal(data.personal.alice.todos.todo1.completed,true);
  assert.equal(data.shared.tasks[first.taskId].revision,1);
  assert.equal(Object.keys(data.operations.promotions.alice).length,1);
  assert.equal(Object.keys(data.shared.tasks).length,2);

  // Ver.574: no HTTP port or route is deployed. Exercise the EXACT parsed
  // envelope against the actual Auth + Admin RTDB emulator adapters.
  await database.ref('roomsV2/room-a/personal/alice/todos/todo2').set({
    id:'todo2',ownerUid:'alice',text:'次の作業',revision:1,completed:false
  });
  const apiRequest = {
    method:'POST', path:PROMOTION_ROUTE_V574,
    headers:{
      authorization:'Bearer '+signedIn.idToken,
      'content-type':'application/json',
      'x-workboard-schema':PROMOTION_SCHEMA_V574
    },
    body:{schemaVersion:PROMOTION_SCHEMA_V574,roomId:'room-a',intent:{
      todoId:'todo2',expectedRevision:1,requestId:'apiOperationB',
      title:'API受付の試験',description:'検証用の新規タスク'
    }}
  };
  const apiCreated = await handlePromotionHttpV574(apiRequest, service);
  assert.equal(apiCreated.statusCode,201);
  assert.equal(apiCreated.body.status,'created');
  assert.equal(apiCreated.headers['cache-control'],'no-store');
  assert.equal(apiCreated.headers['access-control-allow-origin'],undefined);
  const apiReplay = await handlePromotionHttpV574(apiRequest, service);
  assert.deepEqual(apiReplay.body,{status:'already-applied',taskId:apiCreated.body.taskId});
  const oldClient = await handlePromotionHttpV574({...apiRequest,headers:{
    authorization:'Bearer '+signedIn.idToken,'content-type':'application/json'
  }},service);
  assert.equal(oldClient.body.status,'client-upgrade-required');
  assert.equal(oldClient.statusCode,409);
  const afterApi=(await database.ref('roomsV2/room-a').once('value')).val();
  assert.equal(Object.keys(afterApi.shared.tasks).length,3);
  assert.equal(Object.keys(afterApi.operations.promotions.alice).length,2);
  assert.equal(afterApi.personal.alice.todos.todo2.revision,2);
  assert.equal(afterApi.personal.alice.todos.todo2.completed,true);
  assert.equal((await handleRoomTodoPromotionV572({...request,roomId:'room-b'},service)).status,
    'forbidden');

  // Ver.578: real Auth token -> EXISTING Admin room transaction adapter.
  // Only synthetic old task data. No HTTP route or production config.
  const legacyEditKey='legacy_'+('x'.repeat(180));
  const editRef=database.ref('roomsV2/room-a/shared/tasks/'+legacyEditKey);
  await editRef.set({
    id:legacyEditKey,title:'旧記録',description:'旧内容',revision:0,
    assignee:'架空担当',createdBy:'作成者',history:[{body:'旧履歴'}],
    comments:[{body:'既存返信'}],checklist:[{text:'確認',done:false}],
    legacyExtension:{untouched:true}
  });
  const oldTask=(await editRef.once('value')).val();
  const editRequest={
    authorizationHeader:'Bearer '+signedIn.idToken,roomId:'room-a',
    intent:{taskKey:legacyEditKey,expectedRevision:0,requestId:'editOperationV578',
      title:'一括更新の検証',description:'本文のみ変更'}
  };
  const editFirst=await handleRoomTaskEditV578(editRequest,service);
  assert.deepEqual(editFirst,{status:'updated',taskKey:legacyEditKey,revision:1});
  const editReplay=await handleRoomTaskEditV578(editRequest,service);
  assert.deepEqual(editReplay,{status:'already-applied',taskKey:legacyEditKey,revision:1});
  assert.equal((await handleRoomTaskEditV578({...editRequest,intent:{
    ...editRequest.intent,requestId:'editAnotherV578'
  }},service)).status,'conflict');
  const editedTask=(await editRef.once('value')).val();
  assert.equal(editedTask.title,'一括更新の検証');
  assert.equal(editedTask.revision,1);
  assert.deepEqual(editedTask.history,oldTask.history);
  assert.deepEqual(editedTask.comments,oldTask.comments);
  assert.deepEqual(editedTask.checklist,oldTask.checklist);
  assert.deepEqual(editedTask.legacyExtension,oldTask.legacyExtension);
  const operation=(await database.ref(
    'roomsV2/room-a/operations/taskEdits/alice/editOperationV578'
  ).once('value')).val();
  assert.equal(operation.revision,1);
  assert.equal(operation.authorUid,'alice');
  assert.equal(operation.digest.length,64);
  assert.equal(operation.title,undefined);
  assert.equal(operation.description,undefined);
  // Formal private writes through the existing real Auth/RTDB adapter.
  // A separate synthetic room proves viewer-own writes and admin isolation.
  const privateRoom=database.ref('roomsV2/room-personal');
  await privateRoom.set({access:{members:{alice:'admin',bob:'viewer'}},
    internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},
    shared:{tasks:{keep:{title:'Keep',revision:1}}},personal:{alice:{todos:{keep:{id:'keep',ownerUid:'alice',text:'Keep',revision:1,order:0}}}}});
  const privateReq=(intent,token=signedInB.idToken)=>({authorizationHeader:'Bearer '+token,roomId:'room-personal',intent});
  const beforePrivate=(await privateRoom.get()).val();
  const todoCreate=privateReq({kind:'create',requestId:'privateTodoCreate',text:'Synthetic ToDo',memo:'Memo',completed:false});
  const todoAck=await handlePersonalTodoWrite(todoCreate,service);
  assert.equal(todoAck.status,'applied');assert.equal(todoAck.revision,1);
  const personalTodoId=todoAck.todoId;
  assert.equal((await privateRoom.child('personal/bob/todos/'+personalTodoId+'/ownerUid').get()).val(),'bob');
  assert.deepEqual(await handlePersonalTodoWrite(todoCreate,service),{status:'already-applied',todoId:personalTodoId,revision:1});
  const todoEdit=privateReq({kind:'update',requestId:'privateTodoEdit',todoId:personalTodoId,expectedRevision:1,text:'Updated ToDo',memo:'Memo',completed:true});
  assert.deepEqual(await handlePersonalTodoWrite({...todoEdit,authorizationHeader:'Bearer '+signedIn.idToken},service),{status:'conflict'});
  assert.deepEqual(await handlePersonalTodoWrite(todoEdit,service),{status:'applied',todoId:personalTodoId,revision:2});
  assert.equal((await privateRoom.child('personal/bob/todos/'+personalTodoId+'/completed').get()).val(),true);
  // The actual RTDB transaction commits, then the synthetic transport loses its ACK.
  const lostAckService={...service,async transactRoom(...args){await service.transactRoom(...args);throw Error('synthetic ACK loss');}};
  const todoDelete=privateReq({kind:'delete',requestId:'privateTodoDelete',todoId:personalTodoId,expectedRevision:2});
  assert.deepEqual(await handlePersonalTodoWrite(todoDelete,lostAckService),{status:'indeterminate',retrySameRequestId:true});
  assert.equal((await privateRoom.child('personal/bob/todos').get()).exists(),false);
  assert.deepEqual(await handlePersonalTodoWrite(todoDelete,service),{status:'already-applied',todoId:personalTodoId,revision:3});
  assert.deepEqual(await handlePersonalTodoWrite(todoCreate,service),{status:'already-applied',todoId:personalTodoId,revision:1});
  assert.equal((await privateRoom.child('personal/bob/todos').get()).exists(),false);

  const noteCreate=privateReq({kind:'create',requestId:'privateNoteCreate',page:2});
  const noteAck=await handlePersonalStickyWrite(noteCreate,service);
  assert.equal(noteAck.status,'applied');const personalNoteId=noteAck.noteId;
  const noteRef=privateRoom.child('personal/bob/stickyNotes/'+personalNoteId);
  const noteContent=privateReq({kind:'update',requestId:'privateNoteContent',noteId:personalNoteId,field:'content',expectedRevision:1,values:{text:'Note',format:{text:'Note',runs:[{start:0,end:4,flags:1,color:'blue'}]}}});
  const noteLayout=privateReq({kind:'update',requestId:'privateNoteLayout',noteId:personalNoteId,field:'layout',expectedRevision:1,values:{x:300,page:3}});
  assert.deepEqual(await handlePersonalStickyWrite({...noteContent,authorizationHeader:'Bearer '+signedIn.idToken},service),{status:'conflict'});
  const independent=await Promise.all([handlePersonalStickyWrite(noteContent,service),handlePersonalStickyWrite(noteLayout,service)]);
  assert.deepEqual(independent,[{status:'applied',noteId:personalNoteId},{status:'applied',noteId:personalNoteId}]);
  const savedNote=(await noteRef.get()).val();
  assert.equal(savedNote.ownerUid,'bob');assert.equal(savedNote.content.text,'Note');
  assert.deepEqual(savedNote.content.format,{revision:2,runs:[{start:0,end:4,flags:1,color:'blue'}]});
  assert.equal(savedNote.layout.revision,2);assert.equal(savedNote.layout.x,300);assert.equal(savedNote.layout.page,3);
  const noteDelete=privateReq({kind:'delete',requestId:'privateNoteDelete',noteId:personalNoteId,expectedRevisions:{content:2,appearance:1,layout:2,mobile:1}});
  assert.deepEqual(await handlePersonalStickyWrite(noteDelete,lostAckService),{status:'indeterminate',retrySameRequestId:true});
  assert.equal((await noteRef.get()).exists(),false);
  assert.deepEqual(await handlePersonalStickyWrite(noteDelete,service),{status:'already-applied',noteId:personalNoteId});
  assert.deepEqual(await handlePersonalStickyWrite(noteCreate,service),{status:'already-applied',noteId:personalNoteId});
  assert.equal((await noteRef.get()).exists(),false);
  await privateRoom.child('internal/identities/bob/approved').set(false);
  const revokedPrivate=(await privateRoom.get()).val();
  for(const [handler,command] of [[handlePersonalTodoWrite,todoCreate],[handlePersonalStickyWrite,noteCreate]]){
    assert.deepEqual(await handler(command,service),{status:'forbidden'});
  }
  assert.deepEqual((await privateRoom.get()).val(),revokedPrivate);
  assert.deepEqual(revokedPrivate.personal.alice,beforePrivate.personal.alice);
  assert.deepEqual(revokedPrivate.shared,beforePrivate.shared);
  console.log('FORMAL_PERSONAL_WRITES_AUTH_AND_RTDB_PASSED: demo only');

  // Formal account messaging candidate: real Auth and RTDB, no Edge deployment.
  const formalRoomId='room-formal-messaging',formalRoom=database.ref('roomsV2/'+formalRoomId);
  const alicePerson='p_'+'c'.repeat(32),bobPerson='p_'+'d'.repeat(32);
  const formalRoster={revision:1,people:{[alicePerson]:{displayName:'Alice'},[bobPerson]:{displayName:'Bob'}}};
  await formalRoom.set({access:{members:{alice:'admin',bob:'viewer'}},internal:{
    identities:{alice:{approved:true,displayName:'Alice',personId:alicePerson},bob:{approved:true,displayName:'Bob',personId:bobPerson}},
    messagingAccountUids:{[alicePerson]:'alice',[bobPerson]:'bob'}},shared:{tasks:{keep:{title:'Keep'}}}});
  await database.ref('messagingRosterV1/'+formalRoomId).set(formalRoster);
  const formalAdmin=createFirebaseMessagingDeviceAdmin({auth,database,formalAccountProjectId:DEMO_PROJECT_V573});
  const formalAccess=createFormalMessagingAccess({auth,database,expectedProjectId:DEMO_PROJECT_V573});
  const formalActor=token=>readApprovedMessagingActor({token,roomId:formalRoomId,...formalAccess});
  const approveAlice={action:'approve-account',roomId:formalRoomId,uid:'alice',personId:alicePerson,displayName:'Alice'};
  const approveBob={action:'approve-account',roomId:formalRoomId,uid:'bob',personId:bobPerson,displayName:'Bob'};
  assert.deepEqual(await formalAdmin.run(approveAlice,{apply:true}),{status:'ok',changed:true,applied:true});
  assert.deepEqual(await formalAdmin.run(approveBob,{apply:true}),{status:'ok',changed:true,applied:true});
  assert.deepEqual(await formalAdmin.run(approveBob,{apply:true}),{status:'ok',changed:false,applied:false});
  assert.deepEqual(await formalActor(signedIn.idToken),{uid:'alice',personId:alicePerson});
  assert.deepEqual(await formalActor(signedInB.idToken),{uid:'bob',personId:bobPerson});
  const anonymousLogin=await fetch('http://'+authHost+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',
    {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({returnSecureToken:true})});
  assert.equal(anonymousLogin.ok,true);
  const anonymousAccount=await anonymousLogin.json();
  assert.equal((await auth.verifyIdToken(anonymousAccount.idToken,true)).firebase.sign_in_provider,'anonymous');
  const oldBinding=database.ref('messagingAccessV1/'+formalRoomId+'/'+anonymousAccount.localId);
  await oldBinding.set({uid:anonymousAccount.localId,roomId:formalRoomId,personId:bobPerson,displayName:'Bob',approved:true,active:true});
  assert.equal(await formalActor(anonymousAccount.idToken),null);
  // Withdraw the synthetic board approval without changing the existing token or
  // legacy binding. This tests the real read gate, not a live suspension writer.
  await formalRoom.child('internal/identities/bob').update({approved:false,suspendedAt:2000,suspendedByUid:'alice'});
  assert.equal(await formalActor(signedInB.idToken),null);
  assert.deepEqual(await formalAdmin.run(approveBob,{apply:true}),{status:'forbidden'});
  const legacyBob={...approveBob,action:'approve-device'};
  assert.deepEqual(await formalAdmin.run(legacyBob,{apply:true}),{status:'forbidden'});
  const oldAdmin=createFirebaseMessagingDeviceAdmin({auth,database});
  assert.deepEqual(await oldAdmin.run(legacyBob,{apply:true}),{status:'ok',changed:false,applied:false});
  assert.equal(await formalActor(signedInB.idToken),null);
  // A stale approval flag alone cannot clear a recorded suspension.
  await formalRoom.child('internal/identities/bob/approved').set(true);
  assert.equal(await formalActor(signedInB.idToken),null);
  assert.equal(await formalActor(anonymousAccount.idToken),null);
  assert.deepEqual(await formalActor(signedIn.idToken),{uid:'alice',personId:alicePerson});
  assert.deepEqual((await database.ref('messagingRosterV1/'+formalRoomId).get()).val(),formalRoster);
  assert.deepEqual((await formalRoom.child('shared/tasks/keep').get()).val(),{title:'Keep'});
  console.log('FORMAL_MESSAGING_AUTHORITY_AUTH_AND_RTDB_PASSED: demo only');

  // An approved membership cannot override the current token's email policy.
  await auth.updateUser('alice',{emailVerified:false});
  const unverifiedLogin=await fetch(
    'http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',
    {method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({email,password,returnSecureToken:true})});
  assert.equal(unverifiedLogin.ok,true);
  const unverifiedToken=(await unverifiedLogin.json()).idToken;
  assert.equal(typeof unverifiedToken,'string');
  assert.deepEqual(await handleRoomTodoPromotionV572({...request,authorizationHeader:'Bearer '+unverifiedToken},service),{status:'unauthenticated'});
  assert.deepEqual(await handleRoomTaskEditV578({...editRequest,authorizationHeader:'Bearer '+unverifiedToken},service),{status:'unauthenticated'});
  assert.deepEqual(await handlePersonalTodoWrite(privateReq(todoCreate.intent,unverifiedToken),service),{status:'unauthenticated'});
  assert.deepEqual(await handlePersonalStickyWrite(privateReq(noteCreate.intent,unverifiedToken),service),{status:'unauthenticated'});
  await auth.updateUser('alice',{emailVerified:true});
  // Revocation of room approval denies both saved requests without requiring
  // token renewal; compare the entire post-revocation room before/after.
  await database.ref('roomsV2/room-a/internal/identities/alice/approved').set(false);
  const revokedRoom=(await database.ref('roomsV2/room-a').get()).val();
  assert.deepEqual(await handleRoomTodoPromotionV572(request,service),{status:'forbidden'});
  assert.deepEqual(await handleRoomTaskEditV578(editRequest,service),{status:'forbidden'});
  assert.deepEqual((await database.ref('roomsV2/room-a').get()).val(),revokedRoom);
  await database.ref('roomsV2/room-a/internal/identities/alice/approved').set(true);
  await database.ref('roomsV2/room-a/access/members/alice').set('viewer');
  assert.equal((await handleRoomTaskEditV578(editRequest,service)).status,'forbidden');
  await database.ref('roomsV2/room-a/access/members/alice').set('editor');
  await database.ref('roomsV2/room-a/access/members/alice').remove();
  assert.equal((await handleRoomTodoPromotionV572(request,service)).status,'forbidden');
  await auth.updateUser('alice',{disabled:true});
  assert.equal((await handleRoomTodoPromotionV572(request,service)).status,'unauthenticated');
  const previous = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
  try { assert.throws(()=>createDemoAdminServiceV573(app), /接続条件/); }
  finally { process.env.FIREBASE_AUTH_EMULATOR_HOST=previous; }
  assert.throws(()=>createDemoAdminServiceV573({
    options:{projectId:'real-live-project',databaseURL:DEMO_DB_URL_V573}
  }),/接続条件/);
  console.log('VER573_ADMIN_AUTH_AND_RTDB_EMULATOR_PASSED: demo only');
  console.log('VER574_HTTP_COMPAT_AUTH_AND_REPLAY_PASSED: no HTTP deployment, demo only');
  console.log('VER575_LEGACY_READ_ONLY_AUDIT_PASSED: no migration destination was written');
  console.log('VER576_LOSSLESS_SCHEMA_DRY_RUN_PASSED: no destination writer');
  console.log('VER578_TRUSTED_TASK_EDIT_AND_REPLAY_PASSED: demo Admin Auth+RTDB only');
  console.log('VER579_AUTH_IDENTITY_ACCOUNT_SWITCH_PASSED: Auth+Admin emulators only');
} finally {
  await deleteApp(app);
}
