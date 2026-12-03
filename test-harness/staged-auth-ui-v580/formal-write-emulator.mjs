// Real Auth, HTTP and RTDB integration. Synthetic loopback fixture only.
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';
import {createDemoAdminServiceV573,DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../../security/firebase-admin-staging-v573.mjs';
import {handleRoomTaskEditV578,handlePersonalTodoWrite} from '../../security/room-promotion-request-v572.mjs';
import {startStagedAuthPreviewV580} from './server.mjs';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001'||DEMO_PROJECT_V573!=='demo-task-kanri-v568')throw Error('Local demo emulators required');
const preview=await startStagedAuthPreviewV580({formalMode:true});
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
 // The HTTP gate denies stopped users even when their original token is still
 // present. Then bypass that preflight to test the actual transaction fence.
 await preview.setDemoSuspensionForTest('alice',true);
 const stopped=(await room.get()).val();
 const nextTask={...task,requestId:'nextEditA',expectedRevision:2,title:'Must not save'};
 assert.deepEqual(await send('task-edit',alice,nextTask,403),{status:'forbidden'});
 assert.deepEqual(await handleRoomTaskEditV578({authorizationHeader:alice,roomId:'room-a',intent:nextTask},service),{status:'forbidden'});
 assert.deepEqual(await handleRoomTaskEditV578({authorizationHeader:alice,roomId:'room-a',intent:task},service),{status:'forbidden'});
 assert.deepEqual(await handlePersonalTodoWrite({authorizationHeader:alice,roomId:'room-a',intent:create},service),{status:'forbidden'});
 assert.deepEqual((await room.get()).val(),stopped);
 await preview.setDemoSuspensionForTest('bob',true);
 assert.deepEqual(await send('todo-write',bob,create,403),{status:'forbidden'});
 assert.deepEqual(await handlePersonalTodoWrite({authorizationHeader:bob,roomId:'room-a',intent:create},service),{status:'forbidden'});
 console.log('FORMAL_ORIGIN_BOARD_WRITE_HTTP_EMULATOR_PASSED: demo only');
}finally{await preview.close();await room.remove();await deleteApp(app);}
