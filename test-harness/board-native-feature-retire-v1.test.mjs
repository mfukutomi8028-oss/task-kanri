import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.FEATURE_SOURCE||new URL('../work-features-v167.js',import.meta.url),'utf8');
function section(start,end){const i=source.indexOf(start),j=source.indexOf(end,i+start.length);assert.ok(i>=0&&j>i);return source.slice(i,j);}
const head=section('  const boardStorage','  function escapeHtml');
const read=section('  async function ensureFirebase()','  function createMemoNav()').replace("import('./board-firebase-connection-v1.mjs?v=683')",'loadConnection()');
const observers=section('  function observeCoreDom()','  function showFeatureMessage(');
const init=section('  async function init()','  if (document.readyState');
const commit=section('  async function commitMemo(','\n  }')+'\n  }\n';
const cleanup=section('  async function cleanupOrphanStarts()','\n  }')+'\n  }\n';
const del=section('  async function deleteMemoByIdV167','  async function deleteCurrentMemo');
const save=section('  async function persistStartDate(','  // Presentations share this sidecar');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({formal=true,failAt=0,retireAt=0,stopThrows=0,connectFailure=false,delayConnect=false}={}){
  let active=true,seq=0,resolveConnect;
  const scope={status:'bound',uid:'demo',roomId:'room-a',displayName:'Demo',role:'editor'},window=new EventTarget();
  const subs=[],paints=[],writes=[],locals=[],mutations=[],frames=new Map(),timers=new Map(),effects=[];
  const cache={getItem:()=>null,setItem:(k,v)=>{if(formal&&!active)throw Error('retired cache');writes.push([k,v]);},removeItem:k=>writes.push([k,null])};
  if(formal)window.WorkBoardStorageV1={...cache,readScope:()=>active?scope:null};
  window.firebaseConfig={apiKey:'demo',databaseURL:'http://127.0.0.1:9017'};
  const retire=()=>{active=false;window.dispatchEvent(new Event('workboard:account-retired'));};
  const main=new EventTarget(),document={getElementById:id=>id==='mainContent'?main:null};
  class MutationObserver{constructor(fn){this.fn=fn;this.active=false;mutations.push(this);}observe(){this.active=true;}disconnect(){this.active=false;}}
  const sdk={ref:(_db,path)=>path,onValue(path,receive,failed){const n=subs.length+1;if(n===failAt)throw Error('register failure');const s={path,receive,failed,stops:0};subs.push(s);if(n===retireAt)retire();return()=>{s.stops++;if(n===stopThrows)throw Error('stop failed');};}};
  const connection={db:{},sdk};
  const loadConnection=async()=>({connectBoardFirebaseV1:async()=>{if(connectFailure)throw Error('connect failed');return delayConnect?new Promise(resolve=>resolveConnect=resolve):connection;}});
  const noop=()=>{};
  const ctx=vm.createContext({window,document,localStorage:cache,Event,Date,MutationObserver,loadConnection,
    getRoomId:()=>scope.roomId,loadLocalMemos:()=>{locals.push('memo');return {old:{title:'Old'}}},loadLocalTasks:()=>{locals.push('tasks');return {}},loadLocalStarts:()=>{locals.push('starts');return {}},
    createMemoNav:noop,handleMemoNavigationClick:noop,ensureMemoView:noop,ensureStartDateField:noop,ensureReservedTaskButton:noop,bindCoreNavigationExit:noop,
    renderMemoView:()=>paints.push('memo'),applyFutureTaskUi:()=>paints.push('tasks'),populateStartDateFromCurrentTask:noop,renderReservedTaskDialogIfOpen:noop,
    memoStorageKey:()=> 'memos',startStorageKey:()=> 'starts',showFeatureMessage:noop,
    currentUser:()=> 'Demo',finiteRevision:v=>Number(v)||0,confirm:()=>true,todayIso:()=> '2026-12-11',formatDate:v=>v,
    memoRepository:{commit:async()=>{effects.push('commit');return true;},remove:async()=>{effects.push('remove');return true;}},startDateRepository:{cleanupOrphans:async()=>effects.push('cleanup'),save:async()=>{effects.push('save-start');return {ok:true};}},
    paletteMemoSubscribersV369:new Set(),
    setTimeout:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{frames.set(++seq,fn);return seq;},cancelAnimationFrame:id=>frames.delete(id),console:{warn(){},error(){}}});
  vm.runInContext(head+read+observers+init+commit+cleanup+del+save+'\nthis.api={init,subscribeFeatureData,commitMemo,cleanupOrphanStarts,deleteMemoByIdV167,persistStartDate,state:featureState};',ctx);
  const boot=async()=>{await ctx.api.init();await tick();};
  return {api:ctx.api,window,subs,paints,writes,locals,mutations,frames,timers,effects,retire,boot,invalidate:()=>{active=false;},finish:()=>resolveConnect(connection),emit:(s,value={demo:{title:'Synthetic'}})=>s.receive({val:()=>value})};
}
test('formal business memo and task-start readers release all three subscriptions on retirement',async()=>{
  const f=fixture({stopThrows:2});await f.boot();assert.equal(f.subs.length,3);f.emit(f.subs[0]);const paints=f.paints.length,writes=f.writes.length;f.retire();f.retire();assert.deepEqual(f.subs.map(s=>s.stops),[1,1,1]);
  for(const s of f.subs)assert.doesNotThrow(()=>f.emit(s));assert.equal(f.paints.length,paints);assert.equal(f.writes.length,writes);assert.equal(Object.keys(f.api.state.memos).length,0);assert.equal(f.api.state.online,false);
});
test('retirement during SDK subscription registration closes the late disposer without registering more listeners',async()=>{
  const f=fixture({retireAt:2});await f.boot();assert.equal(f.subs.length,2);assert.deepEqual(f.subs.map(s=>s.stops),[1,1]);
});
test('late connection resolution cannot subscribe after scope is retired',async()=>{
  const f=fixture({delayConnect:true});await f.boot();f.retire();f.finish();await tick();assert.equal(f.subs.length,0);assert.equal(f.api.state.online,false);
});
test('formal connection failure never treats device cache as loaded authoritative records',async()=>{
  const f=fixture({connectFailure:true});await f.boot();assert.deepEqual(f.locals,[]);assert.equal(f.api.state.tasksLoaded,false);assert.equal(f.api.state.startsLoaded,false);assert.equal(Object.keys(f.api.state.memos).length,0);
});
test('formal read denial releases other listeners and clears the old memo cache',async()=>{
  const f=fixture();await f.boot();f.emit(f.subs[0]);assert.equal(Object.keys(f.api.state.memos).length,1);f.subs[0].failed(Error('denied'));assert.deepEqual(f.subs.map(s=>s.stops),[1,1,1]);assert.equal(Object.keys(f.api.state.memos).length,0);assert.equal(f.api.state.online,false);assert.ok(f.writes.some(([key,val])=>key==='memos'&&val===null));
});
test('a queued DOM reconciliation and midnight refresh cannot run or rearm after retirement',async()=>{
  const f=fixture();await f.boot();f.mutations[0].fn([]);const frame=[...f.frames.values()][0],timer=[...f.timers.values()][0].fn;const count=f.paints.length;f.retire();assert.equal(f.frames.size,0);assert.equal(f.timers.size,0);assert.equal(f.mutations[0].active,false);frame();timer();assert.equal(f.paints.length,count);assert.equal(f.timers.size,0);assert.equal(f.mutations[0].active,false);
});
test('formal shared memo and orphan cleanup cannot use legacy write repositories',async()=>{
  const f=fixture();await f.boot();assert.equal(await f.api.commitMemo({id:'memo'},1),false);await f.api.cleanupOrphanStarts();f.emit(f.subs[1]);f.emit(f.subs[2]);assert.deepEqual(f.effects,[]);
});
test('unsigned path preserves existing three subscriptions and legacy write delegates',async()=>{
  const f=fixture({formal:false});await f.boot();assert.equal(f.subs.length,3);f.window.dispatchEvent(new Event('workboard:account-retired'));assert.deepEqual(f.subs.map(s=>s.stops),[0,0,0]);assert.equal(await f.api.commitMemo({id:'memo'},1),true);await f.api.cleanupOrphanStarts();assert.deepEqual(f.effects,['commit','cleanup']);
});
test('formal memo deletion and start-date saves stop before legacy persistence',async()=>{
  const f=fixture();await f.boot();f.emit(f.subs[0],{memo:{title:'Synthetic',revision:1}});
  const deleted=await f.api.deleteMemoByIdV167('memo',1,'Demo');assert.equal(deleted.ok,false);assert.equal(deleted.error,'write-not-available');
  assert.equal(await f.api.persistStartDate('task','2026-12-12',0),false);assert.deepEqual(f.effects,[]);
});
