import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.CORE_SOURCE||new URL('../app.js',import.meta.url),'utf8');
const setupStart=source.indexOf('async function setupFirebase()');
const ownerStart=source.indexOf('const scopedCoreSubscriptions = new Set();');
const setupEnd=source.indexOf('function markCollectionReady(',setupStart);
const renderStart=source.indexOf('let subscriptionRenderFrame = null;');
const renderEnd=source.indexOf('function renderCore()',renderStart);
assert.ok(setupStart>=0&&renderStart>setupStart);
const code=source.slice(ownerStart<0?setupStart:ownerStart,setupEnd<0?renderStart:setupEnd)+source.slice(renderStart,renderEnd<0?undefined:renderEnd);
function fixture({formal=true,failAt=0,retireAt=0,throwOnStop=0,waitConnection=false}={}){
  let active=true,seq=0,resolveConnection;
  const reads=[],errors=[],paints=[],subs=[],frames=new Map(),fallback=[];
  const window=new EventTarget();Object.assign(window,{firebaseConfig:{apiKey:'demo',databaseURL:'http://127.0.0.1:9017'},WORK_BOARD_TEST:{emulator:true}});
  const state={firebaseReady:false,connectionMode:'initializing',collectionState:{formalWrites:'blocked'}};
  const retire=()=>{active=false;window.dispatchEvent(new Event('workboard:account-retired'));};
  const sdk={ref:(_db,path)=>path,onValue(path,receive,failed){
    const ordinal=subs.length+1;if(ordinal===failAt)throw Error('synthetic subscription failure');
    const entry={path,receive,failed,stops:0};subs.push(entry);
    if(ordinal===retireAt)retire();
    return()=>{entry.stops++;if(ordinal===throwOnStop)throw Error('synthetic stop failure');};
  }};
  const scope=formal?{uid:'demo'}:null,connection={db:{},sdk};
  const ctx=vm.createContext({window,state,accountScope:scope,ROOM_ID:'test-room',boardScopeCurrent:()=>!formal||active,
    connectBoardFirebaseV1:()=>waitConnection?new Promise(resolve=>{resolveConnection=resolve;}):Promise.resolve(connection),
    ref:null,get:null,onValue:null,set:null,update:null,push:null,remove:null,serverTimestamp:null,runTransaction:null,
    todoCollectionPath:()=>formal?'boardPrivateV1/test-room/demo/todos':'rooms/test-room/todos',
    setConnectionMode:mode=>{state.connectionMode=mode;},
    applyBoardMetaSnapshot:v=>reads.push(['meta',v]),applyOwnStatusSettings:v=>reads.push(['status',v]),
    mergeSubscribedCollection:(kind,v)=>reads.push([kind,v]),applyTodoSync:v=>reads.push(['todos',v]),
    markCollectionReady:kind=>reads.push(['ready',kind]),markCollectionError:kind=>errors.push(kind),
    syncStatusOptions:()=>{},$:()=>null,elements:{},syncScheduleReminderWatcher:()=>{},
    boardStorage:{removeItem:()=>{throw Error('retired cache write');}},todosKey:()=> 'todos',
    loadLocalTasks:()=>fallback.push('tasks'),loadLocalSchedules:()=>fallback.push('schedules'),loadLocalKnowledge:()=>fallback.push('knowledge'),loadLocalTodos:()=>fallback.push('todos'),
    requestAnimationFrame:fn=>{frames.set(++seq,fn);return seq;},cancelAnimationFrame:id=>frames.delete(id),
    document:{},journalTaskV411:()=>false,renderCore:()=>paints.push('paint'),showRenderError:()=>errors.push('render'),console:{warn(){},error(){}}});
  vm.runInContext(code+'\nthis.api={setupFirebase,scheduleSubscribedRender,render};',ctx);
  return {api:ctx.api,window,state,reads,errors,paints,subs,frames,fallback,retire,invalidate:()=>{active=false;},finishConnection:()=>resolveConnection(connection),emit:s=>s.receive({val:()=>({demo:true})})};
}
test('retiring a formal document releases each of six core subscriptions exactly once',async()=>{
  const f=fixture();await f.api.setupFirebase();assert.equal(f.subs.length,6);
  f.retire();f.retire();assert.deepEqual(f.subs.map(s=>s.stops),[1,1,1,1,1,1]);
  for(const s of f.subs){f.emit(s);s.failed(Error('late error'));}
  assert.deepEqual(f.reads,[]);assert.deepEqual(f.errors,[]);assert.equal(f.state.firebaseReady,false);assert.equal(f.state.connectionMode,'remote-degraded');
});
test('a failed subscription disposer cannot prevent the other disposers from running',async()=>{
  const f=fixture({throwOnStop:2});await f.api.setupFirebase();f.retire();assert.deepEqual(f.subs.map(s=>s.stops),[1,1,1,1,1,1]);
});
test('retirement during synchronous SDK registration closes the just-registered listener and never starts remaining ones',async()=>{
  const f=fixture({retireAt:2});await f.api.setupFirebase();assert.equal(f.subs.length,2);assert.deepEqual(f.subs.map(s=>s.stops),[1,1]);
});
test('partial subscription registration failure detaches existing listeners and rejects late data without local fallback',async()=>{
  const f=fixture({failAt:4});await f.api.setupFirebase();assert.equal(f.subs.length,3);assert.deepEqual(f.subs.map(s=>s.stops),[1,1,1]);
  f.emit(f.subs[0]);assert.deepEqual(f.reads,[]);assert.deepEqual(f.fallback,[]);assert.equal(f.state.connectionMode,'remote-degraded');
});
test('scope loss before the retirement event releases listeners on the first stale callback',async()=>{
  const f=fixture();await f.api.setupFirebase();f.invalidate();f.emit(f.subs[0]);assert.deepEqual(f.subs.map(s=>s.stops),[1,1,1,1,1,1]);assert.deepEqual(f.reads,[]);
});
test('retirement cancels an already queued frame and rejects late frame and direct render',async()=>{
  const f=fixture();await f.api.setupFirebase();f.api.scheduleSubscribedRender();const pending=[...f.frames.values()][0];f.retire();assert.equal(f.frames.size,0);
  pending();f.api.render();f.api.scheduleSubscribedRender();assert.deepEqual(f.paints,[]);assert.equal(f.frames.size,0);
});
test('retirement during connection setup prevents any core subscriptions',async()=>{
  const f=fixture({waitConnection:true});const boot=f.api.setupFirebase();f.retire();f.finishConnection();await boot;assert.equal(f.subs.length,0);
});
test('unsigned entry keeps its five direct subscriptions and frame coalescing',async()=>{
  const f=fixture({formal:false});await f.api.setupFirebase();assert.equal(f.subs.length,5);f.window.dispatchEvent(new Event('workboard:account-retired'));assert.deepEqual(f.subs.map(s=>s.stops),[0,0,0,0,0]);
  f.api.scheduleSubscribedRender();f.api.scheduleSubscribedRender();assert.equal(f.frames.size,1);[...f.frames.values()][0]();assert.deepEqual(f.paints,['paint']);
});
