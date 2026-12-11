import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Exercise actual Classic startup and write entry points with a synthetic SDK.
// The source override is only for local verification of exact source excerpts.
const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)return '';
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['boardScopeCurrent','todoCollectionPath','todoRecordPath','todoOwner','setupFirebase','executeWrite'].map(extract).join('\n');
function fixture({config=true}={}){
  const accountScope=Object.freeze({status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor'});
  let scope=accountScope;
  const state={connectionMode:'initializing',todoRaw:{a:{text:'private'}},todoBarriers:{a:1},todos:[{id:'a'}]};
  const subscriptions=new Map(),localReads=[],removed=[],events=[];
  const sdk={ref:(_,path)=>path,onValue:(path,receive,fail)=>{subscriptions.set(path,{receive,fail});return ()=>subscriptions.delete(path);}};
  const context=vm.createContext({accountScope,formalStorage:true,ROOM_ID:'room-a',state,
    window:{firebaseConfig:config?{apiKey:'synthetic',databaseURL:'https://example.invalid'}:{}},
    boardStorage:{readScope:()=>scope,removeItem:key=>removed.push(key)},
    connectBoardFirebaseV1:async()=>({db:{},sdk}),
    setConnectionMode:mode=>{state.connectionMode=mode;},markCollectionError:()=>{state.connectionMode='remote-degraded';},
    markCollectionReady:()=>{},applyTodoSync:a=>events.push(a),scheduleSubscribedRender:()=>{},
    loadLocalTasks:()=>localReads.push('tasks'),loadLocalSchedules:()=>localReads.push('schedules'),
    loadLocalKnowledge:()=>localReads.push('knowledge'),loadLocalTodos:()=>localReads.push('todos'),
    todosKey:()=> 'system-task-todos:room-a',console:{warn:()=>{}},
    operationKey:(kind,id)=>`${kind}:${id}`,sharedWriteCoordinator:{execute:async(kind,id,writer)=>{
      try{await Promise.resolve();await writer(`${kind}:${id}`);return {ok:true};}catch(error){return {ok:false,error:error.message};}
    }},ref:undefined,get:undefined,onValue:undefined,set:undefined,update:undefined,push:undefined,remove:undefined,serverTimestamp:undefined,runTransaction:undefined});
  vm.runInContext(code,context);
  return {state,subscriptions,localReads,removed,events,setup:context.setupFirebase,write:context.executeWrite,retire:()=>{scope=null;}};
}
const privatePath='boardPrivateV1/room-a/alice/todos';
test('formal startup subscribes only to the approved private ToDo collection, not the mixed meta parent',async()=>{
  const f=fixture();await f.setup();
  assert.ok(f.subscriptions.has(privatePath));
  assert.ok(!f.subscriptions.has('rooms/room-a/todos'));
  assert.ok(!f.subscriptions.has('rooms/room-a/meta'));
});
test('missing config never enables formal local-only mode or restores a legacy cache',async()=>{
  const f=fixture({config:false});await f.setup();
  assert.equal(f.state.connectionMode,'remote-degraded');assert.deepEqual(f.localReads,[]);
});
test('private read denial clears the private ToDo snapshot instead of restoring a cache',async()=>{
  const f=fixture();await f.setup();
  const subscription=f.subscriptions.get(privatePath)||f.subscriptions.get('rooms/room-a/todos');
  subscription.fail(new Error('permission-denied'));
  assert.equal(f.state.todos.length,0);assert.equal(Object.keys(f.state.todoRaw).length,0);
  assert.deepEqual(f.removed,['system-task-todos:room-a']);assert.deepEqual(f.localReads,[]);
});
test('late private snapshot after retirement cannot reach the reducer',async()=>{
  const f=fixture();await f.setup();f.retire();
  const subscription=f.subscriptions.get(privatePath)||f.subscriptions.get('rooms/room-a/todos');
  subscription.receive({val:()=>({a:{text:'late'}})});assert.equal(f.events.length,0);
});
test('retirement while a write is queued prevents its writer from running',async()=>{
  const f=fixture();f.state.connectionMode='remote-online';let calls=0;
  const pending=f.write('todo-update','a',()=>{calls++;});f.retire();
  const result=await pending;assert.equal(result.ok,false);assert.equal(calls,0);
});
test('retirement during an already started writer prevents a success acknowledgement',async()=>{
  const f=fixture();f.state.connectionMode='remote-online';
  const result=await f.write('todo-update','a',()=>{f.retire();return {committed:true};});
  assert.equal(result.ok,false);
});
