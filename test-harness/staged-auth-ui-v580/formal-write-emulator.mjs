// Real Auth, HTTP and RTDB integration. Synthetic loopback fixture only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';
import {createDemoAdminServiceV573,DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../../security/firebase-admin-staging-v573.mjs';
import {handleRoomTaskEditV578,handlePersonalTodoWrite,handleRoomTaskLifecycle,handlePersonalStickyWrite,handleRoomScheduleWrite,handlePersonalStatusSettingsWrite} from '../../security/room-promotion-request-v572.mjs';
import {startStagedAuthPreviewV580} from './server.mjs';
import {verifyFormalKnowledgeTransaction,verifyFormalKnowledgeHttp} from './formal-knowledge-transaction-emulator.mjs';
import {verifyFormalSharedStatusTransaction} from './formal-shared-status-transaction-emulator.mjs';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001'||DEMO_PROJECT_V573!=='demo-task-kanri-v568')throw Error('Local demo emulators required');
const preview=await startStagedAuthPreviewV580({formalMode:true,knowledgePreview:true,sharedStatusPreview:true});
const app=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-write-test');
const room=getDatabase(app).ref('roomsV2/room-a'),service=createDemoAdminServiceV573(app);
const read=async path=>(await room.child(path).get()).val();
async function signIn(uid,password){
 const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:uid+'@example.invalid',password,returnSecureToken:true}),signal:AbortSignal.timeout(10000)});
 assert.equal(response.ok,true);const result=await response.json();assert.equal(result.localId,uid);assert.equal(typeof result.idToken,'string');return 'Bearer '+result.idToken;
}
async function send(path,authorizationHeader,intent,status){
 const response=await fetch(preview.url+'/formal/'+path,{method:'POST',headers:{origin:preview.url,authorization:authorizationHeader,'content-type':'application/json'},body:JSON.stringify(intent),signal:AbortSignal.timeout(15000)});
 assert.equal(response.status,status,path);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('set-cookie'),null);return response.json();
}
try{
 const alice=await signIn('alice','Demo-Only-A!580'),bob=await signIn('bob','Demo-Only-B!580');
 // Real Auth bearer, HTTP and RTDB read of the same migrated record shape.
 const statusBefore=await read('personal');
 const aRef=room.child('personal/alice/statusSettings'),bRef=room.child('personal/bob/statusSettings');
 const settingsScope=(uid,role)=>({uid,roomId:'room-a',displayName:uid==='alice'?'\u8077\u54e1A':'\u8077\u54e1B',role,canWriteShared:role==='editor'});
 const aStatuses=['Private A','\u5b8c\u4e86'],bStatuses=['Private B','\u5b8c\u4e86'];
 try{
  assert.deepEqual(await send('status-settings',alice,undefined,200),{status:'ok',scope:settingsScope('alice','editor'),settings:null});
  await aRef.set({ownerUid:'alice',statuses:aStatuses});await bRef.set({ownerUid:'bob',statuses:bStatuses});
  const stored=await read('personal');
  assert.deepEqual(await send('status-settings',alice,undefined,200),{status:'ok',scope:settingsScope('alice','editor'),settings:{statuses:aStatuses}});
  assert.deepEqual(await send('status-settings',bob,undefined,200),{status:'ok',scope:settingsScope('bob','viewer'),settings:{statuses:bStatuses}});
  assert.deepEqual(await send('status-settings',alice,{uid:'bob'},400),{status:'invalid-request'});
  assert.deepEqual(await read('personal'),stored);
  await aRef.set({ownerUid:'bob',statuses:bStatuses});
  assert.deepEqual(await send('status-settings',alice,undefined,503),{status:'unavailable'});
  assert.deepEqual(await send('status-settings',bob,undefined,200),{status:'ok',scope:settingsScope('bob','viewer'),settings:{statuses:bStatuses}});
 }finally{await aRef.remove();await bRef.remove();}
 assert.deepEqual(await read('personal'),statusBefore);
 console.log('FORMAL_ORIGIN_STATUS_SETTINGS_HTTP_EMULATOR_PASSED: demo only');
 // Actual signed-in account writes to the existing isolated RTDB transaction.
 // Restore all synthetic settings and receipts before subsequent scenarios.
 const addStatus={kind:'add',requestId:'settingsAddA',baseline:aStatuses,status:'New A'};
 {
  const original=(await room.get()).val(),route='status-settings-write';
  try{
   assert.deepEqual(await send(route,alice,addStatus,409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),original);
   await aRef.set({ownerUid:'alice',statuses:aStatuses});
   await bRef.set({ownerUid:'bob',statuses:bStatuses});
   const before=(await room.get()).val();
   for(const forged of [{...addStatus,uid:'bob'},{...addStatus,ownerUid:'bob'},{...addStatus,kind:'rename'},{...addStatus,kind:'delete'}]){
    assert.deepEqual(await send(route,alice,forged,400),{status:'invalid-request'});
   }
   assert.deepEqual(await send(route,bob,addStatus,409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),before);
   assert.deepEqual(await send(route,alice,addStatus,200),{status:'applied',requestId:addStatus.requestId});
   const ownAdded=[...aStatuses,'New A'];
   assert.deepEqual(await read('personal/alice/statusSettings'),{ownerUid:'alice',statuses:ownAdded});
   const committed=(await room.get()).val();
   assert.deepEqual(await send(route,alice,addStatus,200),{status:'already-applied',requestId:addStatus.requestId});
   assert.deepEqual(await send(route,alice,{...addStatus,status:'Changed A'},409),{status:'conflict'});
   assert.deepEqual(await send(route,alice,{...addStatus,requestId:'settingsStaleA'},409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),committed);
   const bobCommand={...addStatus,baseline:bStatuses,status:'New B'};
   assert.deepEqual(await send(route,bob,bobCommand,200),{status:'applied',requestId:bobCommand.requestId});
   const bobAdded=[...bStatuses,'New B'];
   const order=['New A',...aStatuses];
   const reorder={kind:'reorder',requestId:'settingsOrderA',baseline:ownAdded,statuses:order};
   assert.deepEqual(await send(route,alice,reorder,200),{status:'applied',requestId:reorder.requestId});
   assert.deepEqual(await send('status-settings',alice,undefined,200),{status:'ok',scope:settingsScope('alice','editor'),settings:{statuses:order}});
   assert.deepEqual(await send('status-settings',bob,undefined,200),{status:'ok',scope:settingsScope('bob','viewer'),settings:{statuses:bobAdded}});
   const ordered=(await room.get()).val();
   assert.deepEqual(await send(route,alice,addStatus,200),{status:'already-applied',requestId:addStatus.requestId});
   assert.deepEqual((await room.get()).val(),ordered);
   // Two valid commands with the same observed baseline cannot both commit.
   const commands=['Race A','Race B'].map((status,i)=>({kind:'add',requestId:'settingsRace'+i,baseline:order,status}));
   const results=await Promise.all(commands.map(async command=>{
    const response=await fetch(preview.url+'/formal/'+route,{method:'POST',headers:{origin:preview.url,authorization:alice,'content-type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(15000)});
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(response.headers.get('set-cookie'),null);
    return {command,code:response.status,answer:await response.json()};
   }));
   assert.deepEqual(results.map(x=>x.code).sort((a,b)=>a-b),[200,409]);
   const winner=results.find(x=>x.code===200),loser=results.find(x=>x.code===409);
   assert.deepEqual(winner.answer,{status:'applied',requestId:winner.command.requestId});
   assert.deepEqual(loser.answer,{status:'conflict'});
   const final=(await room.get()).val(),finalStatuses=[...order,winner.command.status];
   assert.deepEqual(final.personal.alice.statusSettings,{ownerUid:'alice',statuses:finalStatuses});
   assert.deepEqual(final.personal.bob.statusSettings,{ownerUid:'bob',statuses:bobAdded});
   assert.deepEqual(Object.keys(final.operations.personalStatusSettingsWrites.alice).sort(),[addStatus.requestId,reorder.requestId,winner.command.requestId].sort());
   assert.deepEqual(Object.keys(final.operations.personalStatusSettingsWrites.bob),[bobCommand.requestId]);
   assert.deepEqual(await send(route,alice,winner.command,200),{status:'already-applied',requestId:winner.command.requestId});
   assert.deepEqual((await room.get()).val(),final);
   const strip=value=>{
    const copy=structuredClone(value);
    for(const uid of ['alice','bob'])delete copy.personal[uid].statusSettings;
    if(copy.operations){delete copy.operations.personalStatusSettingsWrites;if(!Object.keys(copy.operations).length)delete copy.operations;}
    return copy;
   };
   assert.deepEqual(strip(final),strip(before));
  }finally{await room.set(original);}
  assert.deepEqual((await room.get()).val(),original);
  console.log('FORMAL_ORIGIN_STATUS_SETTINGS_WRITE_HTTP_EMULATOR_PASSED: demo only');
 }

 // Real authenticated retirement against a controlled synthetic shared set.
 // All demo data, including receipts, is restored even if an assertion fails.
 {
  const original=(await room.get()).val(),route='status-settings-write',done='\u5b8c\u4e86';
  const listA=['Retire A','In use A',done],listB=['Retire B','Retire A',done];
  const rename={kind:'rename',requestId:'settingsRenameA',baseline:listA,status:'Retire A',nextStatus:'Renamed A'};
  const remove={kind:'delete',requestId:'settingsRemoveB',baseline:listB,status:'Retire B'};
  try{
   await room.child('shared').set({tasks:{one:{status:'In use A',revision:1,recurrence:'monthly',history:[{text:'Preserve original history',createdAt:1}]},two:{status:'\u672a\u7740\u624b',revision:1}},schedules:{one:{title:'Preserve schedule'}}});
   await aRef.set({ownerUid:'alice',statuses:listA});await bRef.set({ownerUid:'bob',statuses:listB});
   const before=(await room.get()).val();
   assert.deepEqual(await send(route,alice,{...rename,status:'In use A'},409),{status:'conflict'});
   assert.deepEqual(await send(route,alice,{kind:'delete',requestId:'deleteUsed',baseline:listA,status:'In use A'},409),{status:'conflict'});
   assert.deepEqual(await send(route,bob,rename,409),{status:'conflict'});
   assert.deepEqual(await send(route,bob,{...remove,force:true},400),{status:'invalid-request'});
   assert.deepEqual((await room.get()).val(),before);
   assert.deepEqual(await send(route,alice,rename,200),{status:'applied',requestId:rename.requestId});
   assert.deepEqual(await read('personal/alice/statusSettings'),{ownerUid:'alice',statuses:['Renamed A','In use A',done]});
   assert.deepEqual(await read('personal/bob/statusSettings'),{ownerUid:'bob',statuses:listB});
   assert.deepEqual(await send(route,bob,remove,200),{status:'applied',requestId:remove.requestId});
   assert.deepEqual(await send('status-settings',alice,undefined,200),{status:'ok',scope:settingsScope('alice','editor'),settings:{statuses:['Renamed A','In use A',done]}});
   assert.deepEqual(await send('status-settings',bob,undefined,200),{status:'ok',scope:settingsScope('bob','viewer'),settings:{statuses:['Retire A',done]}});
   const saved=(await room.get()).val();
   assert.equal(saved.operations.personalStatusSettingsWrites.alice[rename.requestId].kind,'rename');
   assert.equal(saved.operations.personalStatusSettingsWrites.bob[remove.requestId].kind,'delete');
   assert.deepEqual(await send(route,alice,rename,200),{status:'already-applied',requestId:rename.requestId});
   assert.deepEqual(await send(route,bob,remove,200),{status:'already-applied',requestId:remove.requestId});
   assert.deepEqual(await send(route,alice,{...rename,requestId:'staleRename'},409),{status:'conflict'});
   assert.deepEqual(await send(route,alice,{...rename,nextStatus:'Other A'},409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),saved);
   const strip=value=>{
    const copy=structuredClone(value);
    for(const uid of ['alice','bob'])delete copy.personal[uid].statusSettings;
    if(copy.operations){delete copy.operations.personalStatusSettingsWrites;if(!Object.keys(copy.operations).length)delete copy.operations;}
    return copy;
   };
   assert.deepEqual(strip(saved),strip(before));
   await room.child('shared/tasks/three').set({status:'Retire A',revision:1});
   const withNewReference=(await room.get()).val();
   assert.deepEqual(await send(route,alice,rename,200),{status:'already-applied',requestId:rename.requestId});
   assert.deepEqual(await send(route,bob,{kind:'delete',requestId:'retireNewReference',baseline:['Retire A',done],status:'Retire A'},409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),withNewReference);
  }finally{await room.set(original);}
  assert.deepEqual((await room.get()).val(),original);
  console.log('FORMAL_ORIGIN_STATUS_SETTINGS_RETIREMENT_HTTP_EMULATOR_PASSED: demo only');
 }


 // Exercise actual trusted transaction/HTTP writes with private settings, not
 // a fixture-only planner. Restore this synthetic room before other drills.
 {
  const baseline=(await room.get()).val();
  try{
   await aRef.set({ownerUid:'alice',statuses:aStatuses});await bRef.set({ownerUid:'bob',statuses:bStatuses});
   const made=await send('task-lifecycle',alice,{kind:'create',requestId:'customTaskHttpA',title:'Synthetic custom status task',description:'Preserve body'},200);
   const key=made.taskKey,baseRow=await read('shared/tasks/'+key);
   const move={kind:'status',requestId:'customMoveHttpA',taskKey:key,expectedRevision:1,status:aStatuses[0],completedMemo:''};
   assert.deepEqual(await send('task-lifecycle',bob,move,403),{status:'forbidden'});
   assert.deepEqual(await send('task-lifecycle',alice,{...move,status:bStatuses[0]},409),{status:'conflict'});
   assert.deepEqual(await send('task-lifecycle',alice,{...move,status:'\u5b8c \u4e86'},400),{status:'invalid-request'});
   assert.deepEqual(await send('task-lifecycle',alice,move,200),{status:'applied',taskKey:key,revision:2});
   const changed=await read('shared/tasks/'+key);assert.equal(changed.status,aStatuses[0]);assert.equal(changed.completedAt,0);
   const finish={...move,requestId:'customFinishHttpA',expectedRevision:2,status:'\u5b8c\u4e86',completedMemo:'Synthetic memo'};
   assert.deepEqual(await send('task-lifecycle',alice,finish,200),{status:'applied',taskKey:key,revision:3});
   const finished=await read('shared/tasks/'+key);assert.ok(finished.completedAt>0);assert.equal(finished.completedMemo,finish.completedMemo);
   const reopen={...move,requestId:'customReopenHttpA',expectedRevision:3};
   assert.deepEqual(await send('task-lifecycle',alice,reopen,200),{status:'applied',taskKey:key,revision:4});
   const latest=await read('shared/tasks/'+key);assert.equal(latest.status,aStatuses[0]);assert.equal(latest.completedAt,0);
   // RTDB may elide empty strings only where the existing model allows it;
   // the trusted writer stores the explicit empty completion memo.
   assert.equal(latest.completedMemo,'');assert.equal(latest.revision,4);
   assert.deepEqual(latest.history.slice(0,-3),baseRow.history);
   assert.deepEqual(await read('personal/bob/statusSettings'),{ownerUid:'bob',statuses:bStatuses});
   await aRef.remove();
   assert.deepEqual(await send('task-lifecycle',alice,reopen,200),{status:'already-applied',taskKey:key,revision:4});
   assert.deepEqual(await send('task-lifecycle',alice,{...move,requestId:'customStaleHttpA'},409),{status:'conflict'});
   assert.deepEqual(await send('task-lifecycle',alice,{...move,requestId:'customUnconfiguredHttpA',expectedRevision:4,status:aStatuses[0]},409),{status:'conflict'});
   assert.deepEqual(await read('shared/tasks/'+key),latest);
  }finally{await room.set(baseline);}
  assert.deepEqual((await room.get()).val(),baseline);
  console.log('FORMAL_ORIGIN_CUSTOM_STATUS_HTTP_EMULATOR_PASSED: demo only');
 }
 const task={taskKey:'sample',expectedRevision:1,requestId:'taskEditA',title:'Synthetic updated task',description:'Synthetic body'};
 const beforeAlice=await read('personal/alice'),beforeBob=await read('personal/bob');
 assert.deepEqual(await send('task-edit',bob,task,403),{status:'forbidden'});
 assert.deepEqual(await send('task-edit',alice,{...task,ownerUid:'bob'},400),{status:'invalid-request'});
 assert.deepEqual(await send('task-edit',alice,task,200),{status:'updated',taskKey:'sample',revision:2});
 assert.deepEqual(await send('task-edit',alice,task,200),{status:'already-applied',taskKey:'sample',revision:2});
 assert.deepEqual(await send('task-edit',alice,{...task,requestId:'staleEditA'},409),{status:'conflict'});
 assert.deepEqual(await send('task-edit',alice,{...task,description:'Different command'},409),{status:'conflict'});
 const saved=await read('shared/tasks/sample');assert.equal(saved.title,task.title);assert.equal(saved.description,task.description);assert.equal(saved.revision,2);
 const create={kind:'create',requestId:'todoCreateB',text:'Synthetic private ToDo',memo:'Keep memo',completed:false};
 const created=await send('todo-write',bob,create,200);assert.equal(created.status,'applied');assert.equal(created.revision,1);assert.match(created.todoId,/^formalTodo_[0-9a-f]{64}$/);
 const todoId=created.todoId;
 assert.deepEqual(await send('todo-write',bob,create,200),{status:'already-applied',todoId,revision:1});
 const update={kind:'update',requestId:'todoEditB',todoId,expectedRevision:1,text:'Synthetic updated ToDo',memo:'Keep memo',completed:true};
 assert.deepEqual(await send('todo-write',alice,update,409),{status:'conflict'});
 assert.deepEqual(await send('todo-write',bob,update,200),{status:'applied',todoId,revision:2});
 const own=await read('personal/bob/todos/'+todoId);assert.equal(own.ownerUid,'bob');assert.equal(own.memo,'Keep memo');assert.equal(own.completed,true);
 const remove={kind:'delete',requestId:'todoDeleteB',todoId,expectedRevision:2};
 assert.deepEqual(await send('todo-write',bob,remove,200),{status:'applied',todoId,revision:3});
 assert.deepEqual(await send('todo-write',bob,remove,200),{status:'already-applied',todoId,revision:3});
 assert.deepEqual(await send('todo-write',bob,create,200),{status:'already-applied',todoId,revision:1});assert.equal(await read('personal/bob/todos/'+todoId),null);
 assert.deepEqual(await read('personal/alice'),beforeAlice);assert.deepEqual(await read('personal/bob'),beforeBob);

 // Use actual bearer authentication, HTTP projection and RTDB transaction.
 const readBoard=async authorizationHeader=>{
  const response=await fetch(preview.url+'/formal/board',{method:'POST',headers:{origin:preview.url,authorization:authorizationHeader},signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');return (await response.json()).board;
 };
 const createReorder=async(requestId,text,completed=false)=>(await send('todo-write',bob,{kind:'create',requestId,text,memo:'Preserve memo',completed},200)).todoId;
 const firstId=await createReorder('reorderFirst','Synthetic first');
 const secondId=await createReorder('reorderSecond','Synthetic second');
 const doneId=await createReorder('reorderDone','Synthetic completed',true);
 const reorderBefore=await read('personal/bob'),otherBefore=await read('personal/alice');
 const board=await readBoard(bob);assert.equal(board.todoReorderAvailable,true);
 assert.deepEqual(board.todos.map(row=>row.id),[secondId,firstId,'sample-bob',doneId]);
 const move={kind:'reorder',requestId:'reorderMove',todoId:firstId,expectedRevision:1,direction:'up',baseline:[[secondId,1],[firstId,1],['sample-bob',1]]};
 const wholeBefore=(await room.get()).val();
 assert.deepEqual(await send('todo-write',alice,move,409),{status:'conflict'});
 assert.deepEqual(await send('todo-write',bob,{...move,ownerUid:'alice'},400),{status:'invalid-request'});
 assert.deepEqual((await room.get()).val(),wholeBefore);
 assert.deepEqual(await send('todo-write',bob,move,200),{status:'applied',todoId:firstId,revision:2});
 const moved=await read('personal/bob');
 assert.deepEqual((await readBoard(bob)).todos.map(row=>[row.id,row.revision]),[[firstId,2],[secondId,2],['sample-bob',1],[doneId,1]]);
 for(const id of [firstId,secondId]){
  const row=moved.todos[id],original=reorderBefore.todos[id];assert.deepEqual(row,{...original,order:reorderBefore.todos[id===firstId?secondId:firstId].order,revision:2,updatedAt:row.updatedAt});
 }
 assert.deepEqual(moved.todos['sample-bob'],reorderBefore.todos['sample-bob']);assert.deepEqual(moved.todos[doneId],reorderBefore.todos[doneId]);
 assert.deepEqual(await send('todo-write',bob,move,200),{status:'already-applied',todoId:firstId,revision:2});
 assert.deepEqual(await send('todo-write',bob,{...move,requestId:'staleMove'},409),{status:'conflict'});
 assert.deepEqual(await read('personal/bob'),moved);
 const drop={kind:'reorder',requestId:'reorderDrop',todoId:firstId,expectedRevision:2,targetId:'sample-bob',after:true,baseline:[[firstId,2],[secondId,2],['sample-bob',1]]};
 assert.deepEqual(await send('todo-write',bob,drop,200),{status:'applied',todoId:firstId,revision:3});
 assert.deepEqual((await readBoard(bob)).todos.map(row=>[row.id,row.revision]),[[secondId,2],['sample-bob',1],[firstId,3],[doneId,1]]);
 const dropped=await read('personal/bob');assert.deepEqual(dropped.todos[secondId],moved.todos[secondId]);assert.deepEqual(dropped.todos['sample-bob'],moved.todos['sample-bob']);assert.deepEqual(dropped.todos[doneId],moved.todos[doneId]);
 assert.deepEqual(await send('todo-write',bob,drop,200),{status:'already-applied',todoId:firstId,revision:3});
 assert.deepEqual(await read('personal/bob'),dropped);
 for(const [id,revision,requestId] of [[firstId,3,'reorderDeleteFirst'],[secondId,2,'reorderDeleteSecond'],[doneId,1,'reorderDeleteDone']])
  assert.deepEqual(await send('todo-write',bob,{kind:'delete',requestId,todoId:id,expectedRevision:revision},200),{status:'applied',todoId:id,revision:revision+1});
 assert.deepEqual(await send('todo-write',bob,drop,200),{status:'already-applied',todoId:firstId,revision:3});
 assert.equal(await read('personal/bob/todos/'+firstId),null);
 assert.deepEqual(await read('personal/bob'),beforeBob);assert.deepEqual(await read('personal/alice'),otherBefore);
 console.log('FORMAL_ORIGIN_TODO_REORDER_HTTP_EMULATOR_PASSED: demo only');

 // Current-day completed reorder uses the real trusted service and RTDB.
 // The archive timestamp is controlled synthetic test data, never live data.
 const completedFirst=await createReorder('completedFirst','Synthetic completed first',true);
 const completedSecond=await createReorder('completedSecond','Synthetic completed second',true);
 const archivedId=await createReorder('completedArchive','Synthetic archive',true);
 await room.child('personal/bob/todos/'+archivedId+'/completedAt').set(Date.now()-2*86400000);
 const completedBefore=await read('personal/bob'),completedOtherBefore=await read('personal/alice');
 const completedBoard=await readBoard(bob);
 const day=completedBoard.todoCompletedReorderDay;
 assert.match(day,/^\d{4}-\d{2}-\d{2}$/);
 assert.equal(completedBoard.todoCompletedDropAvailable,true);
 assert.deepEqual(completedBoard.todos.filter(row=>row.completedToday===true).map(row=>row.id),[completedSecond,completedFirst]);
 const completedMove={kind:'reorder',requestId:'completedMove',todoId:completedFirst,expectedRevision:1,direction:'up',segment:'completed-today',day,baseline:[[completedSecond,1],[completedFirst,1]]};
 assert.deepEqual(await send('todo-write',bob,{...completedMove,requestId:'wrongCompletedDay',day:'2000-01-01'},409),{status:'conflict'});
 assert.deepEqual(await send('todo-write',alice,completedMove,409),{status:'conflict'});
 assert.deepEqual(await read('personal/bob'),completedBefore);
 assert.deepEqual(await send('todo-write',bob,completedMove,200),{status:'applied',todoId:completedFirst,revision:2});
 const completedMoved=await read('personal/bob');
 assert.deepEqual((await readBoard(bob)).todos.filter(row=>row.completedToday===true).map(row=>[row.id,row.revision]),[[completedFirst,2],[completedSecond,2]]);
 for(const id of [completedFirst,completedSecond]){
  const row=completedMoved.todos[id],original=completedBefore.todos[id];
  assert.deepEqual(row,{...original,order:completedBefore.todos[id===completedFirst?completedSecond:completedFirst].order,revision:2,updatedAt:row.updatedAt});
 }
 for(const id of ['sample-bob',archivedId])assert.deepEqual(completedMoved.todos[id],completedBefore.todos[id]);
 assert.deepEqual(await send('todo-write',bob,completedMove,200),{status:'already-applied',todoId:completedFirst,revision:2});
 assert.deepEqual(await read('personal/bob'),completedMoved);
 const completedDrop={kind:'reorder',requestId:'completedDrop',todoId:completedFirst,expectedRevision:2,targetId:completedSecond,after:true,segment:'completed-today',day,baseline:[[completedFirst,2],[completedSecond,2]]};
 assert.deepEqual(await send('todo-write',bob,completedDrop,200),{status:'applied',todoId:completedFirst,revision:3});
 const completedDropped=await read('personal/bob');
 assert.deepEqual((await readBoard(bob)).todos.filter(row=>row.completedToday===true).map(row=>[row.id,row.revision]),[[completedSecond,2],[completedFirst,3]]);
 assert.equal(completedDropped.todos[completedFirst].completedAt,completedBefore.todos[completedFirst].completedAt);
 for(const id of [completedSecond,'sample-bob',archivedId])assert.deepEqual(completedDropped.todos[id],completedMoved.todos[id]);
 assert.deepEqual(await send('todo-write',bob,completedDrop,200),{status:'already-applied',todoId:completedFirst,revision:3});
 assert.deepEqual(await read('personal/bob'),completedDropped);
 for(const [id,revision,requestId] of [[completedFirst,3,'deleteCompletedFirst'],[completedSecond,2,'deleteCompletedSecond'],[archivedId,1,'deleteCompletedArchive']])
  assert.deepEqual(await send('todo-write',bob,{kind:'delete',requestId,todoId:id,expectedRevision:revision},200),{status:'applied',todoId:id,revision:revision+1});
 assert.deepEqual(await read('personal/bob'),beforeBob);assert.deepEqual(await read('personal/alice'),completedOtherBefore);
 console.log('FORMAL_ORIGIN_COMPLETED_TODO_REORDER_HTTP_EMULATOR_PASSED: demo only');

 // Personal sticky operations through the existing trusted planner and real RTDB.
 const stickyBefore=await read('personal/bob'),stickyOtherBefore=await read('personal/alice');
 const stickyCreate={kind:'create',requestId:'stickyCreateB',page:2};
 const stickyCreated=await send('sticky-write',bob,stickyCreate,200);
 assert.equal(stickyCreated.status,'applied');assert.match(stickyCreated.noteId,/^formalNote_[0-9a-f]{64}$/);
 const noteId=stickyCreated.noteId;
 assert.deepEqual(await send('sticky-write',bob,stickyCreate,200),{status:'already-applied',noteId});
 const notePath='personal/bob/stickyNotes/'+noteId;
 const initialNote=await read(notePath);
 assert.equal(initialNote.ownerUid,'bob');assert.equal(initialNote.roomId,'room-a');assert.equal(initialNote.content.text,'');assert.equal(initialNote.layout.page,2);
 const initialEditor={revisions:{content:1,appearance:1,layout:1,mobile:1},formatRuns:[],color:'lemon',
  layout:{x:24,y:24,width:280,height:220,zIndex:1,page:2},mobileOrder:1024};
 assert.deepEqual((await readBoard(bob)).stickyNotes.find(row=>row.id===noteId),{id:noteId,text:'',editor:initialEditor});
 assert.equal((await readBoard(alice)).stickyNotes.some(row=>row.id===noteId),false);
 const stickyPeer={kind:'create',requestId:'stickyPeerB',page:2};
 const peerId=(await send('sticky-write',bob,stickyPeer,200)).noteId;
 assert.notEqual(peerId,noteId);
 const peerPath='personal/bob/stickyNotes/'+peerId,peerBefore=await read(peerPath);
 assert.ok(peerBefore.mobile.order>initialNote.mobile.order);
 const stickyMove={kind:'move',requestId:'stickyMoveB',noteId:peerId,direction:'up',expectedRevision:1,expectedLayoutRevision:1};
 assert.deepEqual(await send('sticky-write',bob,stickyMove,200),{status:'applied',noteId:peerId});
 const peerAfter=await read(peerPath);assert.ok(peerAfter.mobile.order<initialNote.mobile.order);
 assert.equal(peerAfter.mobile.revision,2);
 for(const field of ['content','appearance','layout'])assert.deepEqual(peerAfter[field],peerBefore[field]);
 assert.deepEqual(await send('sticky-write',bob,stickyMove,200),{status:'already-applied',noteId:peerId});
 assert.deepEqual(await read(peerPath),peerAfter);
 const stickyLayout={kind:'update',requestId:'stickyLayoutB',noteId,field:'layout',expectedRevision:1,values:{x:320,y:64,page:3,width:300,height:240}};
 const stickyColor={kind:'update',requestId:'stickyColorB',noteId,field:'appearance',expectedRevision:1,values:{color:'mint'}};
 const text='Hello!',runs=[{start:0,end:5,flags:3,color:'blue',size:'large'}];
 const stickyContent={kind:'update',requestId:'stickyContentB',noteId,field:'content',expectedRevision:1,values:{text,format:{text,runs}}};
 const beforeForeignSticky=(await room.get()).val();
 assert.deepEqual(await send('sticky-write',alice,stickyContent,409),{status:'conflict'});
 assert.deepEqual(await send('sticky-write',bob,{...stickyContent,ownerUid:'alice'},400),{status:'invalid-request'});
 assert.deepEqual((await room.get()).val(),beforeForeignSticky);
 for(const command of [stickyLayout,stickyColor,stickyContent])assert.deepEqual(await send('sticky-write',bob,command,200),{status:'applied',noteId});
 const stickySaved=await read(notePath);
 assert.equal(stickySaved.content.text,text);assert.equal(stickySaved.content.revision,2);assert.deepEqual(stickySaved.content.format,{revision:2,runs});
 assert.deepEqual(stickySaved.layout,{...initialNote.layout,...stickyLayout.values,revision:2,updatedAt:stickySaved.layout.updatedAt});
 assert.deepEqual(stickySaved.appearance,{...initialNote.appearance,color:'mint',revision:2,updatedAt:stickySaved.appearance.updatedAt});
 assert.deepEqual(stickySaved.mobile,initialNote.mobile);
 assert.deepEqual((await readBoard(bob)).stickyNotes.find(row=>row.id===noteId),{id:noteId,text,editor:{
  revisions:{content:2,appearance:2,layout:2,mobile:1},formatRuns:runs,color:'mint',
  layout:{x:320,y:64,width:300,height:240,zIndex:1,page:3},mobileOrder:1024}});
 assert.deepEqual((await readBoard(bob)).stickyNotes.find(row=>row.id===peerId).editor.revisions,{content:1,appearance:1,layout:1,mobile:2});
 assert.equal((await readBoard(alice)).stickyNotes.some(row=>row.id===noteId||row.id===peerId),false);
 console.log('FORMAL_ORIGIN_STICKY_PROJECTION_EMULATOR_PASSED: demo only');
 assert.deepEqual(await send('sticky-write',bob,stickyContent,200),{status:'already-applied',noteId});
 assert.deepEqual(await send('sticky-write',bob,{...stickyContent,requestId:'stickyStaleB'},409),{status:'conflict'});
 assert.deepEqual(await read(notePath),stickySaved);
 const stickyRemove={kind:'delete',requestId:'stickyRemoveB',noteId,expectedRevisions:{content:2,appearance:2,layout:2,mobile:1}};
 assert.deepEqual(await send('sticky-write',bob,{...stickyRemove,requestId:'stickyStaleRemoveB',expectedRevisions:{...stickyRemove.expectedRevisions,layout:1}},409),{status:'conflict'});
 assert.deepEqual(await read(notePath),stickySaved);
 assert.deepEqual(await send('sticky-write',bob,stickyRemove,200),{status:'applied',noteId});
 assert.deepEqual(await send('sticky-write',bob,stickyRemove,200),{status:'already-applied',noteId});
 assert.deepEqual(await send('sticky-write',bob,stickyCreate,200),{status:'already-applied',noteId});
 assert.equal(await read(notePath),null);
 assert.deepEqual(await send('sticky-write',bob,{kind:'delete',requestId:'stickyPeerRemoveB',noteId:peerId,expectedRevisions:{content:1,appearance:1,layout:1,mobile:2}},200),{status:'applied',noteId:peerId});
 assert.deepEqual(await read('personal/bob'),stickyBefore);assert.deepEqual(await read('personal/alice'),stickyOtherBefore);
 console.log('FORMAL_ORIGIN_STICKY_HTTP_EMULATOR_PASSED: demo only');

 // Standalone schedules: only this synthetic demo fixture is temporarily
 // replaced with a complete canonical record. The legacy seed is restored.
 const scheduleSharedBefore=await read('shared'),schedulePrivateBefore=await read('personal');
 const sampleScheduleRef=room.child('shared/schedules/sample-schedule');
 const sampleSchedule=await read('shared/schedules/sample-schedule');
 assert.ok(sampleSchedule);
 const canonicalSample={...sampleSchedule,startAt:'2026-12-03T00:00:00.000Z',endAt:'2026-12-03T01:00:00.000Z',
   assignee:'職員A',category:'会議',location:'Synthetic room A',memo:'Keep original memo',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',
   createdAt:1000,createdBy:'職員B',updatedAt:1000,updatedBy:'職員B',extension:{keep:true}};
 const scheduleCreate={kind:'create',requestId:'scheduleCreateA',title:'Synthetic standalone schedule',startAt:'2026-12-03T01:00:00.000Z',endAt:'2026-12-03T02:00:00.000Z',location:'Synthetic room B',memo:'Keep body'};
 await sampleScheduleRef.set(canonicalSample);
 try{
  const scheduleBeforeDenied=(await room.get()).val();
  assert.deepEqual(await send('schedule-write',bob,scheduleCreate,403),{status:'forbidden'});
  assert.deepEqual(await handleRoomScheduleWrite({authorizationHeader:bob,roomId:'room-a',intent:scheduleCreate},service),{status:'forbidden'});
  assert.deepEqual(await send('schedule-write',alice,{...scheduleCreate,assignee:'職員B'},400),{status:'invalid-request'});
  assert.deepEqual(await send('schedule-write',alice,{...scheduleCreate,startAt:'2026-02-30T00:00:00.000Z'},400),{status:'invalid-request'});
  assert.deepEqual(await send('schedule-write',alice,{...scheduleCreate,startAt:'2026-12-03T00:30:00.000Z'},409),{status:'conflict'});
  assert.deepEqual(await send('schedule-write',alice,{kind:'delete',requestId:'scheduleDeleteOld',scheduleId:'sample-schedule',expectedRevision:1},409),{status:'conflict'});
  assert.deepEqual((await room.get()).val(),scheduleBeforeDenied);
  const scheduleMade=await send('schedule-write',alice,scheduleCreate,200);
  assert.equal(scheduleMade.status,'applied');assert.equal(scheduleMade.revision,1);assert.match(scheduleMade.scheduleId,/^formalSchedule_[0-9a-f]{64}$/);
  const scheduleId=scheduleMade.scheduleId,schedulePath='shared/schedules/'+scheduleId;
  assert.deepEqual(await send('schedule-write',alice,scheduleCreate,200),{status:'already-applied',scheduleId,revision:1});
  const scheduleSaved=await read(schedulePath);
  assert.equal(scheduleSaved.assignee,'職員A');assert.equal(scheduleSaved.category,'その他');assert.equal(scheduleSaved.createdBy,'職員A');
  assert.equal(scheduleSaved.memo,scheduleCreate.memo);assert.equal(scheduleSaved.startAt,scheduleCreate.startAt);
  const scheduleBasic={id:scheduleId,title:scheduleCreate.title,startAt:scheduleCreate.startAt,endAt:scheduleCreate.endAt};
  assert.deepEqual((await readBoard(bob)).schedules.find(row=>row.id===scheduleId),scheduleBasic);
  assert.deepEqual((await readBoard(alice)).schedules.find(row=>row.id===scheduleId),{...scheduleBasic,editor:{revision:1,assignee:'職員A',category:'その他',location:scheduleCreate.location,memo:scheduleCreate.memo}});
  assert.deepEqual((await readBoard(alice)).schedules.find(row=>row.id==='sample-schedule'),{id:'sample-schedule',title:canonicalSample.title,startAt:canonicalSample.startAt,endAt:canonicalSample.endAt,editor:{revision:1,assignee:canonicalSample.assignee,category:canonicalSample.category,location:canonicalSample.location,memo:canonicalSample.memo}});
  const scheduleEdit={...scheduleCreate,kind:'update',requestId:'scheduleEditA',scheduleId,expectedRevision:1,title:'Synthetic changed schedule'};
  assert.deepEqual(await send('schedule-write',alice,{...scheduleEdit,expectedRevision:0},409),{status:'conflict'});
  assert.deepEqual(await send('schedule-write',alice,scheduleEdit,200),{status:'applied',scheduleId,revision:2});
  const scheduleEdited=await read(schedulePath);
  assert.equal(scheduleEdited.title,scheduleEdit.title);assert.equal(scheduleEdited.revision,2);
  assert.equal(scheduleEdited.createdAt,scheduleSaved.createdAt);assert.equal(scheduleEdited.assignee,scheduleSaved.assignee);
  assert.deepEqual((await readBoard(alice)).schedules.find(row=>row.id===scheduleId),{...scheduleBasic,title:scheduleEdit.title,editor:{revision:2,assignee:'職員A',category:'その他',location:scheduleCreate.location,memo:scheduleCreate.memo}});
  const scheduleOldEdit={kind:'update',requestId:'scheduleEditOld',scheduleId:'sample-schedule',expectedRevision:1,title:canonicalSample.title,startAt:canonicalSample.startAt,endAt:canonicalSample.endAt,location:canonicalSample.location,memo:'Synthetic updated memo'};
  assert.deepEqual(await send('schedule-write',alice,scheduleOldEdit,200),{status:'applied',scheduleId:'sample-schedule',revision:2});
  const scheduleOldSaved=await read('shared/schedules/sample-schedule');
  assert.deepEqual(scheduleOldSaved.extension,canonicalSample.extension);assert.equal(scheduleOldSaved.assignee,canonicalSample.assignee);
  assert.equal(scheduleOldSaved.category,canonicalSample.category);assert.equal(scheduleOldSaved.createdBy,canonicalSample.createdBy);
  const scheduleDelete={kind:'delete',requestId:'scheduleDeleteA',scheduleId,expectedRevision:2};
  const deletionScope={uid:'alice',roomId:'room-a',displayName:'職員A',role:'editor',canWriteShared:true};
  const eligible={status:'ok',scope:deletionScope,review:{status:'eligible'}};
  const beforeReview=(await room.get()).val();
  assert.deepEqual(await send('schedule-delete-review',bob,scheduleDelete,403),{status:'forbidden'});
  assert.deepEqual(await send('schedule-delete-review',alice,{...scheduleDelete,roomId:'room-b'},400),{status:'invalid-request'});
  assert.deepEqual(await send('schedule-delete-review',alice,{...scheduleDelete,expectedRevision:1},409),{status:'conflict'});
  assert.deepEqual(await send('schedule-delete-review',alice,{...scheduleDelete,scheduleId:'sample-schedule'},409),{status:'conflict'});
  assert.deepEqual(await send('schedule-delete-review',alice,scheduleDelete,200),eligible);
  assert.deepEqual((await room.get()).val(),beforeReview);
  // Introduce a synthetic private dependency after eligibility was obtained.
  // A reviewed command is not permission to skip transaction revalidation.
  const dependency=room.child('personal/bob/reminders/'+scheduleId);
  assert.equal((await dependency.get()).val(),null);
  try{
    await dependency.set({note:'Synthetic private reference'});
    const withDependency=(await room.get()).val();
    assert.deepEqual(await send('schedule-delete-review',alice,scheduleDelete,409),{status:'conflict'});
    assert.deepEqual(await send('schedule-write',alice,scheduleDelete,409),{status:'conflict'});
    assert.deepEqual((await room.get()).val(),withDependency);
  }finally{await dependency.remove();}
  assert.deepEqual((await room.get()).val(),beforeReview);
  assert.deepEqual(await send('schedule-delete-review',alice,scheduleDelete,200),eligible);
  assert.deepEqual(await send('schedule-write',alice,scheduleDelete,200),{status:'applied',scheduleId,revision:3});
  assert.deepEqual(await send('schedule-delete-review',alice,scheduleDelete,409),{status:'conflict'});
  console.log('FORMAL_ORIGIN_SCHEDULE_DELETE_REVIEW_HTTP_EMULATOR_PASSED: demo only');
  for(const [command,revision] of [[scheduleCreate,1],[scheduleEdit,2],[scheduleDelete,3]])assert.deepEqual(await send('schedule-write',alice,command,200),{status:'already-applied',scheduleId,revision});
  assert.equal(await read(schedulePath),null);assert.equal(await read('operations/scheduleTombstones/'+scheduleId),3);
  assert.ok(!(await readBoard(alice)).schedules.some(row=>row.id===scheduleId));

  // The choice source is the migrated legacy metadata, not an identity or
  // permission grant. This fixture is confined to the local demo room.
  const metaRef=room.child('internal/meta'),metaBefore=await read('internal/meta');
  const demoMeta={users:['職員A','職員B'],categories:['会議','その他'],roomName:'検証ルーム',privateSettings:{synthetic:'never disclose'}};
  const selectedCreate={...scheduleCreate,requestId:'scheduleSelectionA',title:'Synthetic selected schedule',startAt:'2026-12-03T00:30:00.000Z',endAt:'2026-12-03T01:30:00.000Z',assignment:{assignee:'職員B',category:'会議'}};
  try{
   await metaRef.set(demoMeta);
   const scheduleScope={uid:'alice',roomId:'room-a',displayName:'職員A',role:'editor',canWriteShared:true};
   const beforeReview=(await room.get()).val();
   assert.deepEqual(await send('schedule-options',alice,undefined,200),{status:'ok',scope:scheduleScope,options:{assignees:['検証ルーム','職員A','職員B'],categories:['会議','その他']}});
   assert.deepEqual(await send('schedule-options',bob,undefined,403),{status:'forbidden'});
   assert.deepEqual(await send('schedule-review',bob,selectedCreate,403),{status:'forbidden'});
   assert.deepEqual(await send('schedule-review',alice,selectedCreate,200),{status:'ok',scope:scheduleScope,review:{status:'clear',conflicts:[]}});
   assert.deepEqual(await send('schedule-review',alice,{...selectedCreate,assignment:{assignee:'Unknown',category:'会議'}},409),{status:'conflict'});
   assert.deepEqual(await send('schedule-review',alice,{...selectedCreate,overlapApproval:'0'.repeat(64)},400),{status:'invalid-request'});
   assert.deepEqual((await room.get()).val(),beforeReview);
   assert.deepEqual(await send('schedule-write',bob,selectedCreate,403),{status:'forbidden'});
   assert.deepEqual(await send('schedule-write',alice,{...selectedCreate,assignment:{assignee:'Unknown',category:'会議'}},409),{status:'conflict'});
   assert.deepEqual(await send('schedule-write',alice,{...selectedCreate,assignment:{assignee:'職員B',category:'Unknown'}},409),{status:'conflict'});
   const selected=await send('schedule-write',alice,selectedCreate,200);
   assert.equal(selected.status,'applied');assert.equal(selected.revision,1);
   const selectedId=selected.scheduleId,selectedPath='shared/schedules/'+selectedId;
   const chosen=await read(selectedPath);
   assert.equal(chosen.assignee,'職員B');assert.equal(chosen.category,'会議');assert.equal(chosen.createdBy,'職員A');
   const reassigned={...selectedCreate,kind:'update',requestId:'scheduleSelectionEditA',scheduleId:selectedId,expectedRevision:1,assignment:{assignee:'職員A',category:'その他'}};
   assert.deepEqual(await send('schedule-write',alice,reassigned,409),{status:'conflict'});
   const preflightBefore=(await room.get()).val();
   const reviewed=await send('schedule-review',alice,reassigned,200);
   assert.deepEqual(reviewed.scope,scheduleScope);assert.equal(reviewed.status,'ok');
   const review=reviewed.review;
   assert.deepEqual(Object.keys(review).sort(),['confirmation','conflicts','status']);
   assert.match(review.confirmation,/^[0-9a-f]{64}$/);
   assert.deepEqual((await room.get()).val(),preflightBefore);
   assert.equal(review.status,'overlap');
   assert.deepEqual(review.conflicts,[{id:'sample-schedule',revision:2,title:scheduleOldSaved.title,startAt:scheduleOldSaved.startAt,endAt:scheduleOldSaved.endAt,assignee:'職員A'}]);
   const confirmed={...reassigned,overlapApproval:review.confirmation};
   await sampleScheduleRef.child('revision').set(3);
   const changedReview=(await send('schedule-review',alice,reassigned,200)).review;
   assert.notEqual(changedReview.confirmation,review.confirmation);assert.equal(changedReview.conflicts[0].revision,3);
   assert.deepEqual(await send('schedule-write',alice,confirmed,409),{status:'conflict'});
   assert.deepEqual(await read(selectedPath),chosen);
   await sampleScheduleRef.set(scheduleOldSaved);
   assert.deepEqual(await send('schedule-write',alice,confirmed,200),{status:'applied',scheduleId:selectedId,revision:2});
   const assigned=await read(selectedPath);
   assert.equal(assigned.assignee,'職員A');assert.equal(assigned.category,'その他');assert.equal(assigned.updatedBy,'職員A');
   assert.ok(assigned.lastChange.details.includes('担当変更'));assert.ok(assigned.lastChange.details.includes('分類変更'));
   assert.equal((await readBoard(alice)).schedules.find(row=>row.id===selectedId).editor.revision,2);
   await metaRef.child('users').set(['職員A']);
   assert.deepEqual(await send('schedule-write',alice,selectedCreate,200),{status:'already-applied',scheduleId:selectedId,revision:1});
   assert.deepEqual(await send('schedule-write',alice,confirmed,200),{status:'already-applied',scheduleId:selectedId,revision:2});
   assert.deepEqual(await send('schedule-write',alice,{...confirmed,overlapApproval:'0'.repeat(64)},409),{status:'conflict'});
   const deleteSelected={kind:'delete',requestId:'scheduleSelectionDeleteA',scheduleId:selectedId,expectedRevision:2};
   assert.deepEqual(await send('schedule-write',alice,deleteSelected,200),{status:'applied',scheduleId:selectedId,revision:3});
   assert.equal(await read(selectedPath),null);
   console.log('FORMAL_ORIGIN_SCHEDULE_SELECTION_OVERLAP_EMULATOR_PASSED: demo only');
   console.log('FORMAL_ORIGIN_SCHEDULE_REVIEW_HTTP_EMULATOR_PASSED: demo only');
  }finally{await metaRef.set(metaBefore);}

  // Exercise the actual relation contract across task and schedule writers.
  // Both planners use the same authorized demo room transaction.
  const relationBefore=(await room.get()).val();
  try{
   const taskMade=await send('task-lifecycle',alice,{kind:'create',requestId:'relationTaskCreateA',title:'Synthetic relation task',description:'Keep task body'},200);
   assert.equal(taskMade.status,'applied');assert.equal(taskMade.revision,1);
   const taskKey=taskMade.taskKey,taskPath='shared/tasks/'+taskKey;
   const relationScope={uid:'alice',roomId:'room-a',displayName:'職員A',role:'editor',canWriteShared:true};
   const relationCreate={...scheduleCreate,requestId:'relationScheduleCreateA',title:'Synthetic linked schedule',relation:{taskId:taskKey,expectedTaskRevision:1}};
   const clear={status:'ok',scope:relationScope,review:{status:'clear',conflicts:[]}};
   const beforeRelationReview=(await room.get()).val();
   assert.deepEqual(await send('schedule-review',bob,relationCreate,403),{status:'forbidden'});
   assert.deepEqual(await send('schedule-review',alice,{...relationCreate,relation:{...relationCreate.relation,roomId:'room-b'}},400),{status:'invalid-request'});
   assert.deepEqual(await send('schedule-review',alice,{...relationCreate,relation:{taskId:'missing-task',expectedTaskRevision:1}},409),{status:'conflict'});
   assert.deepEqual(await send('schedule-review',alice,relationCreate,200),clear);
   assert.deepEqual((await room.get()).val(),beforeRelationReview);
   const changedTask={kind:'status',requestId:'relationTaskStatusA',taskKey,expectedRevision:1,status:'対応中',completedMemo:''};
   assert.deepEqual(await send('task-lifecycle',alice,changedTask,200),{status:'applied',taskKey,revision:2});
   const taskAfterStatus=await read(taskPath),beforeStaleRelation=(await room.get()).val();
   assert.deepEqual(await send('schedule-review',alice,relationCreate,409),{status:'conflict'});
   assert.deepEqual(await send('schedule-write',alice,relationCreate,409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),beforeStaleRelation);
   const fresh={...relationCreate,relation:{taskId:taskKey,expectedTaskRevision:2}};
   assert.deepEqual(await send('schedule-review',alice,fresh,200),clear);
   const linked=await send('schedule-write',alice,fresh,200);
   assert.equal(linked.status,'applied');assert.equal(linked.revision,1);
   const linkedId=linked.scheduleId,linkedPath='shared/schedules/'+linkedId;
   assert.equal((await read(linkedPath)).relatedTaskId,taskKey);
   assert.deepEqual(await read(taskPath),taskAfterStatus);
   const basic={id:linkedId,title:fresh.title,startAt:fresh.startAt,endAt:fresh.endAt};
   assert.deepEqual((await readBoard(alice)).schedules.find(row=>row.id===linkedId),{...basic,editor:{revision:1,assignee:'職員A',category:'その他',location:fresh.location,memo:fresh.memo,relatedTaskId:taskKey}});
   assert.deepEqual((await readBoard(bob)).schedules.find(row=>row.id===linkedId),basic);
   const linkedDelete={kind:'delete',requestId:'relationScheduleDeleteA',scheduleId:linkedId,expectedRevision:1};
   const taskDelete={kind:'delete',requestId:'relationTaskDeleteA',taskKey,expectedRevision:2};
   const beforeLinkedDenials=(await room.get()).val();
   assert.deepEqual(await send('schedule-delete-review',alice,linkedDelete,409),{status:'conflict'});
   assert.deepEqual(await send('schedule-write',alice,linkedDelete,409),{status:'conflict'});
   assert.deepEqual(await send('task-lifecycle',alice,taskDelete,409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),beforeLinkedDenials);
   // Exact committed receipt remains replayable after another task revision.
   assert.deepEqual(await send('task-lifecycle',alice,{...changedTask,requestId:'relationTaskFinishA',expectedRevision:2,status:'完了',completedMemo:'Done'},200),{status:'applied',taskKey,revision:3});
   const latestTask=await read(taskPath);
   assert.deepEqual(await send('schedule-write',alice,fresh,200),{status:'already-applied',scheduleId:linkedId,revision:1});
   const {relation:omitted,...fields}=fresh;
   const linkedEdit={...fields,kind:'update',requestId:'relationScheduleEditA',scheduleId:linkedId,expectedRevision:1,memo:'Updated linked memo'};
   assert.deepEqual(await send('schedule-review',alice,linkedEdit,200),clear);
   assert.deepEqual(await send('schedule-write',alice,linkedEdit,200),{status:'applied',scheduleId:linkedId,revision:2});
   assert.equal((await read(linkedPath)).relatedTaskId,taskKey);
   assert.deepEqual(await read(taskPath),latestTask);
   const unlink={...linkedEdit,requestId:'relationScheduleUnlinkA',expectedRevision:2,relation:{taskId:'',expectedTaskRevision:null}};
   assert.deepEqual(await send('schedule-review',alice,unlink,200),clear);
   assert.deepEqual(await send('schedule-write',alice,unlink,200),{status:'applied',scheduleId:linkedId,revision:3});
   assert.equal((await read(linkedPath)).relatedTaskId,'');
   assert.deepEqual(await read(taskPath),latestTask);
   assert.deepEqual(await send('schedule-write',alice,{...linkedDelete,expectedRevision:3},200),{status:'applied',scheduleId:linkedId,revision:4});
   assert.deepEqual(await send('task-lifecycle',alice,{...taskDelete,expectedRevision:3},200),{status:'applied',taskKey,revision:4});
   assert.equal(await read(linkedPath),null);assert.equal(await read(taskPath),null);
   assert.deepEqual(await read('shared'),relationBefore.shared);
   assert.deepEqual(await read('personal'),relationBefore.personal);
   console.log('FORMAL_ORIGIN_SCHEDULE_RELATION_HTTP_EMULATOR_PASSED: demo only');
  }finally{await room.set(relationBefore);}

  // Actual SDK/HTTP composite transaction, using only the local demo fixture.
  // The injected adapter exceptions happen before or after the real transaction;
  // no production route or fault-injection switch is introduced.
  const compositeBefore=(await room.get()).val();
  try{
   // The earlier selection scenario restored the original empty metadata.
   // Seed the same reviewed demo choices within this isolated scenario.
   await metaRef.set(demoMeta);
   const optionResponse=await send('schedule-options',alice,undefined,200);
   assert.deepEqual(optionResponse,{status:'ok',scope:{uid:'alice',roomId:'room-a',displayName:'職員A',role:'editor',canWriteShared:true},options:{assignees:['検証ルーム','職員A','職員B'],categories:['会議','その他']}});
   const options=optionResponse.options;
   const source={...scheduleCreate,requestId:'compositeSourceA',title:'Synthetic task source',startAt:'2027-01-04T00:00:00.000Z',endAt:'2027-01-04T01:00:00.000Z'};
   const made=await send('schedule-write',alice,source,200);
   const sourceId=made.scheduleId,sourcePath='shared/schedules/'+sourceId;
   const values={title:'Synthetic schedule preparation',description:'日'.repeat(2000),assignee:options.assignees[0],category:options.categories[0],status:'未着手',priority:'中',dueDate:'2027-01-04',dueTime:'09:00',requester:'Synthetic',tags:Array.from({length:20},(_,i)=>'語'.repeat(60)+i),checklist:Array.from({length:40},(_,i)=>({text:'確'.repeat(195)+i,done:i%2===0})),pinned:false,recurrence:'none'};
   const command={kind:'create-from-schedule',requestId:'compositeCreateA',scheduleId:sourceId,expectedScheduleRevision:1,values};
   assert.ok(Buffer.byteLength(JSON.stringify(command))>16384);
   const taskKey='formalTask_'+createHash('sha256').update(JSON.stringify(['alice',command.requestId])).digest('hex');
   const taskPath='shared/tasks/'+taskKey,beforeDenials=(await room.get()).val();
   assert.deepEqual(await send('task-lifecycle',bob,command,403),{status:'forbidden'});
   assert.deepEqual(await send('task-lifecycle',alice,{...command,uid:'alice'},400),{status:'invalid-request'});
   assert.deepEqual(await send('task-lifecycle',alice,{...command,expectedScheduleRevision:0},409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),beforeDenials);
   let competingWrites=0,compositeAttempts=0;
   const racedService={...service,async transactRoom(roomId,updateRoom){
    compositeAttempts++;
    const rival=await handleRoomScheduleWrite({authorizationHeader:alice,roomId,intent:{...source,kind:'update',requestId:'compositeCompetingEditA',scheduleId:sourceId,expectedRevision:1,memo:'Competing edit'}},service);
    assert.deepEqual(rival,{status:'applied',scheduleId:sourceId,revision:2});competingWrites++;
    return service.transactRoom(roomId,updateRoom);
   }};
   assert.deepEqual(await handleRoomTaskLifecycle({authorizationHeader:alice,roomId:'room-a',intent:command},racedService),{status:'conflict'});
   assert.equal(competingWrites,1);assert.equal(compositeAttempts,1);assert.equal(await read(taskPath),null);assert.equal((await read(sourcePath)).relatedTaskId,'');
   assert.deepEqual(await read('shared/tasks'),compositeBefore.shared.tasks);
   const fresh={...command,expectedScheduleRevision:2},ack={status:'applied',taskKey,revision:1,scheduleId:sourceId,scheduleRevision:3};
   let committedTransactions=0;
   const lostService={...service,async transactRoom(roomId,updateRoom){
    const result=await service.transactRoom(roomId,updateRoom);
    assert.equal(result.committed,true);committedTransactions++;
    throw Error('Synthetic post-commit ACK loss');
   }};
   assert.deepEqual(await handleRoomTaskLifecycle({authorizationHeader:alice,roomId:'room-a',intent:fresh},lostService),{status:'indeterminate',retrySameRequestId:true});
   assert.equal(committedTransactions,1);
   const savedTask=await read(taskPath),savedSource=await read(sourcePath);
   assert.equal(savedSource.relatedTaskId,taskKey);assert.equal(savedSource.revision,3);assert.equal(savedSource.memo,'Competing edit');
   assert.equal(savedTask.revision,1);assert.equal(savedTask.title,values.title);assert.equal(savedTask.description,values.description);
   assert.deepEqual(savedTask.tags,values.tags);
   assert.deepEqual(savedTask.checklist.map(({text,done})=>({text,done})),values.checklist);
   assert.equal(new Set(savedTask.checklist.map(row=>row.id)).size,40);
   const afterCommit=(await room.get()).val();
   assert.deepEqual(await send('task-lifecycle',alice,fresh,200),{...ack,status:'already-applied'});
   assert.deepEqual(await send('task-lifecycle',alice,{...fresh,values:{...values,title:'Changed command'}},409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),afterCommit);
   const removeTask={kind:'delete',requestId:'compositeTaskDeleteA',taskKey,expectedRevision:1};
   const removeSchedule={kind:'delete',requestId:'compositeScheduleDeleteA',scheduleId:sourceId,expectedRevision:3};
   assert.deepEqual(await send('task-lifecycle',alice,removeTask,409),{status:'conflict'});
   assert.deepEqual(await send('schedule-write',alice,removeSchedule,409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),afterCommit);
   const unlink={...source,kind:'update',requestId:'compositeUnlinkA',scheduleId:sourceId,expectedRevision:3,memo:savedSource.memo,relation:{taskId:'',expectedTaskRevision:null}};
   assert.deepEqual(await send('schedule-write',alice,unlink,200),{status:'applied',scheduleId:sourceId,revision:4});
   assert.deepEqual(await send('task-lifecycle',alice,removeTask,200),{status:'applied',taskKey,revision:2});
   assert.deepEqual(await send('schedule-write',alice,{...removeSchedule,expectedRevision:4},200),{status:'applied',scheduleId:sourceId,revision:5});
   assert.equal(await read(taskPath),null);assert.equal(await read(sourcePath),null);
   assert.deepEqual(await send('task-lifecycle',alice,fresh,200),{...ack,status:'already-applied'});
   assert.deepEqual(await read('shared'),compositeBefore.shared);assert.deepEqual(await read('personal'),compositeBefore.personal);

   // A separate ordinary HTTP success checks RTDB's empty collection shape.
   // Empty arrays may round-trip as absent properties; do not recreate them
   // by a second client write or mistake absence for a failed commit.
   const emptySource={...source,requestId:'compositeEmptySourceA',title:'Synthetic empty lists source'};
   const emptyMade=await send('schedule-write',alice,emptySource,200);
   const emptyCommand={...command,requestId:'compositeEmptyCreateA',scheduleId:emptyMade.scheduleId,values:{...values,title:'Synthetic empty lists task',description:'',requester:'',dueDate:'',dueTime:'',tags:[],checklist:[]}};
   const emptyKey='formalTask_'+createHash('sha256').update(JSON.stringify(['alice',emptyCommand.requestId])).digest('hex');
   const emptyAck={status:'applied',taskKey:emptyKey,revision:1,scheduleId:emptyMade.scheduleId,scheduleRevision:2};
   assert.deepEqual(await send('task-lifecycle',alice,emptyCommand,200),emptyAck);
   const emptyTask=await read('shared/tasks/'+emptyKey);
   assert.deepEqual(emptyTask.tags??[],[]);assert.deepEqual(emptyTask.checklist??[],[]);
   assert.equal((await read('shared/schedules/'+emptyMade.scheduleId)).relatedTaskId,emptyKey);
   assert.deepEqual(await send('task-lifecycle',alice,emptyCommand,200),{...emptyAck,status:'already-applied'});
   assert.deepEqual(await read('personal'),compositeBefore.personal);
   console.log('FORMAL_ORIGIN_SCHEDULE_TASK_CREATE_HTTP_EMULATOR_PASSED: demo only');
   // Review and delete the actual composite-created task, keeping both
   // related schedules. The prior scenario already verified RTDB empty-list
   // normalization, so the review sees the actual durable task shape.
   const extraSource={...source,requestId:'dependentExtraScheduleA',title:'Synthetic extra linked schedule',startAt:'2027-01-05T00:00:00.000Z',endAt:'2027-01-05T01:00:00.000Z',relation:{taskId:emptyKey,expectedTaskRevision:1}};
   const extraMade=await send('schedule-write',alice,extraSource,200);
   const sourceA=emptyMade.scheduleId,sourceB=extraMade.scheduleId,targetPath='shared/tasks/'+emptyKey;
   const taskDeleteIntent={kind:'delete',requestId:'dependentReviewA',taskKey:emptyKey,expectedRevision:1};
   const deletionScope={uid:'alice',roomId:'room-a',displayName:'職員A',role:'editor',canWriteShared:true};
   const beforeReview=(await room.get()).val();
   const projectedSchedules=[{id:sourceA,title:emptySource.title,startAt:emptySource.startAt,endAt:emptySource.endAt,revision:2},{id:sourceB,title:extraSource.title,startAt:extraSource.startAt,endAt:extraSource.endAt,revision:1}].sort((a,b)=>a.id<b.id?-1:1);
   assert.deepEqual(await send('task-delete-review',bob,taskDeleteIntent,403),{status:'forbidden'});
   assert.deepEqual(await send('task-delete-review',alice,{...taskDeleteIntent,roomId:'room-b'},400),{status:'invalid-request'});
   assert.deepEqual(await send('task-delete-review',alice,{...taskDeleteIntent,scheduleUnlinkApproval:'0'.repeat(64)},400),{status:'invalid-request'});
   assert.deepEqual(await send('task-lifecycle',alice,taskDeleteIntent,409),{status:'conflict'});
   const impact=await send('task-delete-review',alice,taskDeleteIntent,200);
   assert.match(impact.review.confirmation,/^[0-9a-f]{64}$/);
   assert.deepEqual(impact,{status:'ok',scope:deletionScope,review:{status:'eligible',task:{id:emptyKey,title:emptyCommand.values.title,revision:1},schedules:projectedSchedules,confirmation:impact.review.confirmation}});
   assert.deepEqual((await room.get()).val(),beforeReview);
   const confirmed={...taskDeleteIntent,scheduleUnlinkApproval:impact.review.confirmation};
   const privateRef=room.child('personal/bob/reminders/'+emptyKey);
   try{
    await privateRef.set({at:1796263200000,note:'Synthetic private dependency',updatedAt:1000});
    const privateBefore=(await room.get()).val();
    assert.deepEqual(await send('task-delete-review',alice,taskDeleteIntent,409),{status:'conflict'});
    assert.deepEqual(await send('task-lifecycle',alice,confirmed,409),{status:'conflict'});
    assert.deepEqual((await room.get()).val(),privateBefore);
   }finally{await privateRef.remove();}
   assert.deepEqual((await room.get()).val(),beforeReview);
   let deleteAttempts=0,competingUpdates=0;
   const {relation:removedRelation,...extraFields}=extraSource;
   const deleteRaceService={...service,async transactRoom(roomId,updateRoom){
    deleteAttempts++;
    const competing=await handleRoomScheduleWrite({authorizationHeader:alice,roomId,intent:{...extraFields,kind:'update',requestId:'dependentCompetingEditA',scheduleId:sourceB,expectedRevision:1,memo:'Competing edit'}},service);
    assert.deepEqual(competing,{status:'applied',scheduleId:sourceB,revision:2});competingUpdates++;
    return service.transactRoom(roomId,updateRoom);
   }};
   assert.deepEqual(await handleRoomTaskLifecycle({authorizationHeader:alice,roomId:'room-a',intent:confirmed},deleteRaceService),{status:'conflict'});
   assert.equal(deleteAttempts,1);assert.equal(competingUpdates,1);
   assert.deepEqual(await read(targetPath),emptyTask);
   assert.deepEqual(await read('shared/schedules/'+sourceA),beforeReview.shared.schedules[sourceA]);
   const competingRow=await read('shared/schedules/'+sourceB);
   assert.equal(competingRow.relatedTaskId,emptyKey);assert.equal(competingRow.revision,2);assert.equal(competingRow.memo,'Competing edit');
   const afterRace=(await room.get()).val();
   assert.deepEqual(await send('task-lifecycle',alice,confirmed,409),{status:'conflict'});
   const renewed={...taskDeleteIntent,requestId:'dependentReviewB'};
   const newImpact=await send('task-delete-review',alice,renewed,200);
   assert.match(newImpact.review.confirmation,/^[0-9a-f]{64}$/);assert.notEqual(newImpact.review.confirmation,impact.review.confirmation);
   assert.deepEqual(newImpact.review.schedules,projectedSchedules.map(row=>({...row,revision:2})));
   const finalIntent={...renewed,scheduleUnlinkApproval:newImpact.review.confirmation};
   assert.deepEqual((await room.get()).val(),afterRace);
   let deleteCommits=0;
   const deleteLostService={...service,async transactRoom(roomId,updateRoom){
    const result=await service.transactRoom(roomId,updateRoom);
    assert.equal(result.committed,true);deleteCommits++;throw Error('Synthetic post-commit delete ACK loss');
   }};
   assert.deepEqual(await handleRoomTaskLifecycle({authorizationHeader:alice,roomId:'room-a',intent:finalIntent},deleteLostService),{status:'indeterminate',retrySameRequestId:true});
   assert.equal(deleteCommits,1);assert.equal(await read(targetPath),null);
   assert.equal(await read('operations/taskLifecycleTombstones/'+emptyKey),2);
   for(const sid of [sourceA,sourceB]){
    const saved=await read('shared/schedules/'+sid),old=afterRace.shared.schedules[sid];
    assert.equal(saved.relatedTaskId,'');assert.equal(saved.revision,3);
    for(const key of Object.keys(old).filter(key=>!['relatedTaskId','revision','updatedAt','updatedBy','lastChange'].includes(key)))assert.deepEqual(saved[key],old[key]);
   }
   const afterDelete=(await room.get()).val();
   assert.deepEqual(afterDelete.personal,afterRace.personal);
   for(const key of Object.keys(afterRace.shared.tasks).filter(key=>key!==emptyKey))assert.deepEqual(afterDelete.shared.tasks[key],afterRace.shared.tasks[key]);
   assert.deepEqual(await send('task-lifecycle',alice,finalIntent,200),{status:'already-applied',taskKey:emptyKey,revision:2});
   assert.deepEqual(await send('task-lifecycle',alice,{...finalIntent,scheduleUnlinkApproval:'0'.repeat(64)},409),{status:'conflict'});
   assert.deepEqual((await room.get()).val(),afterDelete);
   assert.deepEqual(await send('task-lifecycle',alice,emptyCommand,200),{...emptyAck,status:'already-applied'});
   // A later legitimate schedule edit/delete must not be undone by retry.
   assert.deepEqual(await send('schedule-write',alice,{...extraFields,kind:'update',requestId:'dependentLaterEditA',scheduleId:sourceB,expectedRevision:3,memo:'Later edit'},200),{status:'applied',scheduleId:sourceB,revision:4});
   assert.deepEqual(await send('schedule-write',alice,{kind:'delete',requestId:'dependentLaterDeleteA',scheduleId:sourceA,expectedRevision:3},200),{status:'applied',scheduleId:sourceA,revision:4});
   const laterState=(await room.get()).val();
   assert.deepEqual(await send('task-lifecycle',alice,finalIntent,200),{status:'already-applied',taskKey:emptyKey,revision:2});
   assert.deepEqual((await room.get()).val(),laterState);
   // Ordinary HTTP success, with zero affected schedules, also uses the
   // reviewed command shape without changing the old standalone contract.
   const standalone=await send('task-lifecycle',alice,{kind:'create',requestId:'dependentStandaloneA',title:'Synthetic standalone review',description:''},200);
   const standaloneIntent={kind:'delete',requestId:'dependentStandaloneDeleteA',taskKey:standalone.taskKey,expectedRevision:1};
   const standaloneImpact=await send('task-delete-review',alice,standaloneIntent,200);
   assert.deepEqual(standaloneImpact.review.schedules,[]);
   const standaloneConfirmed={...standaloneIntent,scheduleUnlinkApproval:standaloneImpact.review.confirmation};
   assert.deepEqual(await send('task-lifecycle',alice,standaloneConfirmed,200),{status:'applied',taskKey:standalone.taskKey,revision:2});
   assert.deepEqual(await send('task-lifecycle',alice,standaloneConfirmed,200),{status:'already-applied',taskKey:standalone.taskKey,revision:2});
   console.log('FORMAL_ORIGIN_TASK_DELETE_REVIEW_HTTP_EMULATOR_PASSED: demo only');
  }finally{await room.set(compositeBefore);}
 }finally{await sampleScheduleRef.set(sampleSchedule);}
 assert.deepEqual(await read('shared'),scheduleSharedBefore);assert.deepEqual(await read('personal'),schedulePrivateBefore);
 assert.equal((await readBoard(alice)).schedules.find(row=>row.id==='sample-schedule').editor,undefined);
 console.log('FORMAL_ORIGIN_SCHEDULE_PROJECTION_EMULATOR_PASSED: demo only');
 console.log('FORMAL_ORIGIN_SCHEDULE_HTTP_EMULATOR_PASSED: demo only');

 // Standalone task lifecycle through the same trusted transaction boundary.
 const makeTask={kind:'create',requestId:'lifecycleCreateA',title:'Synthetic standalone task',description:'Keep body'};
 const sharedBefore=await read('shared'),personalBefore=await read('personal');
 assert.deepEqual(await send('task-lifecycle',bob,makeTask,403),{status:'forbidden'});
 assert.deepEqual(await send('task-lifecycle',alice,{...makeTask,uid:'bob'},400),{status:'invalid-request'});
 const made=await send('task-lifecycle',alice,makeTask,200);
 assert.equal(made.status,'applied');assert.equal(made.revision,1);assert.match(made.taskKey,/^formalTask_[0-9a-f]{64}$/);
 const lifecycleKey=made.taskKey;
 assert.deepEqual(await send('task-lifecycle',alice,makeTask,200),{status:'already-applied',taskKey:lifecycleKey,revision:1});
 let lifecycle=await read('shared/tasks/'+lifecycleKey);
 assert.equal(lifecycle.status,'未着手');assert.equal(lifecycle.createdBy,'職員A');assert.equal(lifecycle.description,'Keep body');assert.equal(lifecycle.history.length,1);
 const finish={kind:'status',requestId:'lifecycleFinishA',taskKey:lifecycleKey,expectedRevision:1,status:'完了',completedMemo:'Synthetic memo'};
 assert.deepEqual(await send('task-lifecycle',alice,{...finish,expectedRevision:0},409),{status:'conflict'});
 assert.deepEqual(await send('task-lifecycle',alice,finish,200),{status:'applied',taskKey:lifecycleKey,revision:2});
 const finished=await read('shared/tasks/'+lifecycleKey);
 assert.equal(finished.completedMemo,'Synthetic memo');assert.equal(finished.status,'完了');assert.ok(finished.completedAt>0);assert.deepEqual(finished.history.slice(0,-1),lifecycle.history);
 const removeTask={kind:'delete',requestId:'lifecycleDeleteA',taskKey:lifecycleKey,expectedRevision:2};
 const link=room.child('shared/schedules/lifecycle-linked-schedule');
 await link.set({title:'Synthetic link',relatedTaskId:lifecycleKey,revision:1});
 const beforeDenied=(await room.get()).val();
 assert.deepEqual(await send('task-lifecycle',alice,removeTask,409),{status:'conflict'});
 assert.deepEqual((await room.get()).val(),beforeDenied);
 await link.remove(); // remove the synthetic test dependency only
 assert.deepEqual(await send('task-lifecycle',alice,removeTask,200),{status:'applied',taskKey:lifecycleKey,revision:3});
 for(const [command,revision] of [[makeTask,1],[finish,2],[removeTask,3]])assert.deepEqual(await send('task-lifecycle',alice,command,200),{status:'already-applied',taskKey:lifecycleKey,revision});
 assert.equal(await read('shared/tasks/'+lifecycleKey),null);
 assert.equal(await read('operations/taskLifecycleTombstones/'+lifecycleKey),3);
 assert.deepEqual(await read('shared'),sharedBefore);assert.deepEqual(await read('personal'),personalBefore);
 // Exercise the shared-status review and retirement over the authenticated
 // loopback HTTP boundary. The complete room and affected task IDs stay server-side.
 {
  const original=(await room.get()).val(),done='\u5b8c\u4e86',open='\u672a\u7740\u624b';
  const source='Shared HTTP A',renamed='Shared HTTP B',replacement='HTTP Replace 1205';
  const baseline=[open,source,replacement,done];
  const row=title=>({title,description:'Preserve task body',status:source,revision:1,recurrence:'none',completedAt:0,completedMemo:'',history:[{text:'Preserve prior history',createdAt:1}]});
  const rename={kind:'rename-shared',requestId:'sharedHttpRenameA',baseline,status:source,nextStatus:renamed};
  try{
   await room.child('shared/tasks').set({statusHttpA:row('Synthetic shared task A'),statusHttpB:row('Synthetic shared task B')});
   await room.child('personal/alice/statusSettings').set({ownerUid:'alice',statuses:baseline});
   const before=(await room.get()).val();
   const review=await send('shared-status-review',alice,rename,200);
   assert.deepEqual(Object.keys(review).sort(),['confirmation','count','status','targetStatus']);
   assert.equal(review.status,'ready');assert.equal(review.count,2);assert.equal(review.targetStatus,renamed);
   assert.match(review.confirmation,/^[0-9a-f]{64}$/);assert.deepEqual((await room.get()).val(),before);
   const command={...rename,confirmation:review.confirmation};
   assert.deepEqual(await send('shared-status-retirement',alice,command,200),{status:'applied',requestId:rename.requestId,count:2});
   const renamedRoom=(await room.get()).val();
   assert.deepEqual(renamedRoom.personal.alice.statusSettings,{ownerUid:'alice',statuses:[open,renamed,replacement,done]});
   for(const id of ['statusHttpA','statusHttpB']){assert.equal(renamedRoom.shared.tasks[id].status,renamed);assert.equal(renamedRoom.shared.tasks[id].revision,2);}
   assert.deepEqual(await send('shared-status-retirement',alice,command,200),{status:'already-applied',requestId:rename.requestId,count:2});
   assert.deepEqual((await room.get()).val(),renamedRoom);
   const unused={kind:'rename-shared',requestId:'sharedHttpUnused',baseline:[open,renamed,replacement,done],status:replacement,nextStatus:'Unused HTTP'};
   assert.deepEqual(await send('shared-status-review',alice,unused,200),{status:'not-in-use'});
   const remove={kind:'delete-shared',requestId:'sharedHttpDeleteA',baseline:[open,renamed,replacement,done],status:renamed,replacementStatus:open};
   const deleteReview=await send('shared-status-review',alice,remove,200);
   assert.equal(deleteReview.status,'ready');assert.equal(deleteReview.count,2);assert.equal(deleteReview.targetStatus,open);
   const deleteCommand={...remove,confirmation:deleteReview.confirmation};
   assert.deepEqual(await send('shared-status-retirement',alice,deleteCommand,200),{status:'applied',requestId:remove.requestId,count:2});
   const deletedRoom=(await room.get()).val();
   assert.deepEqual(deletedRoom.personal.alice.statusSettings,{ownerUid:'alice',statuses:[open,replacement,done]});
   for(const id of ['statusHttpA','statusHttpB']){assert.equal(deletedRoom.shared.tasks[id].status,open);assert.equal(deletedRoom.shared.tasks[id].revision,3);}
   assert.deepEqual(await send('shared-status-retirement',alice,deleteCommand,200),{status:'already-applied',requestId:remove.requestId,count:2});
   assert.deepEqual((await room.get()).val(),deletedRoom);
  }finally{await room.set(original);}
  assert.deepEqual((await room.get()).val(),original);
  console.log('FORMAL_ORIGIN_SHARED_STATUS_HTTP_PASSED: demo only');
 }
 // Exercise the internal knowledge/mixed write boundary in its own demo room.
 await verifyFormalSharedStatusTransaction({app,service,alice,bob});
 await verifyFormalKnowledgeTransaction({app,service,alice,bob});
 await verifyFormalKnowledgeHttp({room,send,alice,bob});
 // The HTTP gate denies stopped users even when their original token is still
 // present. Then bypass that preflight to test the actual transaction fence.
 await preview.setDemoSuspensionForTest('alice',true);
 assert.deepEqual(await send('status-settings',alice,undefined,403),{status:'forbidden'});
 assert.deepEqual(await send('status-settings-write',alice,addStatus,403),{status:'forbidden'});
 assert.deepEqual(await handlePersonalStatusSettingsWrite({authorizationHeader:alice,roomId:'room-a',intent:addStatus},service),{status:'forbidden'});
 const stopped=(await room.get()).val();
 const nextTask={...task,requestId:'nextEditA',expectedRevision:2,title:'Must not save'};
 assert.deepEqual(await send('task-edit',alice,nextTask,403),{status:'forbidden'});
 assert.deepEqual(await handleRoomTaskEditV578({authorizationHeader:alice,roomId:'room-a',intent:nextTask},service),{status:'forbidden'});
 assert.deepEqual(await handleRoomTaskEditV578({authorizationHeader:alice,roomId:'room-a',intent:task},service),{status:'forbidden'});
 assert.deepEqual(await handlePersonalTodoWrite({authorizationHeader:alice,roomId:'room-a',intent:create},service),{status:'forbidden'});
 assert.deepEqual(await send('task-lifecycle',alice,makeTask,403),{status:'forbidden'});
 assert.deepEqual(await handleRoomTaskLifecycle({authorizationHeader:alice,roomId:'room-a',intent:makeTask},service),{status:'forbidden'});
 assert.deepEqual(await send('schedule-write',alice,scheduleCreate,403),{status:'forbidden'});
 assert.deepEqual(await send('schedule-options',alice,undefined,403),{status:'forbidden'});
 assert.deepEqual(await send('schedule-review',alice,scheduleCreate,403),{status:'forbidden'});
 assert.deepEqual(await handleRoomScheduleWrite({authorizationHeader:alice,roomId:'room-a',intent:scheduleCreate},service),{status:'forbidden'});
 assert.deepEqual((await room.get()).val(),stopped);
 await preview.setDemoSuspensionForTest('bob',true);
 assert.deepEqual(await send('todo-write',bob,create,403),{status:'forbidden'});
 assert.deepEqual(await handlePersonalTodoWrite({authorizationHeader:bob,roomId:'room-a',intent:create},service),{status:'forbidden'});
 assert.deepEqual(await send('sticky-write',bob,stickyCreate,403),{status:'forbidden'});
 assert.deepEqual(await handlePersonalStickyWrite({authorizationHeader:bob,roomId:'room-a',intent:stickyCreate},service),{status:'forbidden'});
 console.log('FORMAL_ORIGIN_BOARD_WRITE_HTTP_EMULATOR_PASSED: demo only');
 console.log('FORMAL_ORIGIN_TASK_LIFECYCLE_HTTP_EMULATOR_PASSED: demo only');
}finally{await preview.close();await room.remove();await deleteApp(app);}
