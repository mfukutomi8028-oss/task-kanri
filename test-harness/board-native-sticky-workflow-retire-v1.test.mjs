import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createBoardPersonalStickyStore} from '../personal-sticky-store-v659.js';
import {newSticky} from '../personal-sticky-core-v659.js';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';
const room='room-a',uid='demo';
const file=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
function prefix(source,end){const i=source.indexOf(end);return i<0?source:source.slice(0,i);}
const appSource=prefix(file('app.js').slice(file('app.js').indexOf('// The board user selection is not an authentication identity.')),'const elements = {');
const coreSource=prefix(file('workflow-core-v150.js'),'  function applyDependenciesLocal(').replace("import('./board-firebase-connection-v1.mjs?v=683')",'loadConnection()').replace("import('./board-workflow-scope-v1.mjs')",'loadReader()');
const sideSource=prefix(file('workflow-v152.js'),'  function emitBase(');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({formal=true,throwOnStop=false,delayed=false,retireAt=0}={}){
 const scope=Object.freeze({status:'bound',roomId:room,uid,displayName:'Demo',role:'editor'});let current=scope,finishConnection,tx;
 const listeners=new Map(),window=new EventTarget(),add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);
 window.addEventListener=(name,fn,opts)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);add(name,fn,opts);};
 window.removeEventListener=(name,fn,opts)=>{listeners.get(name)?.delete(fn);remove(name,fn,opts);};
 const cache=new Map([['systemTaskUser','Demo'],['systemTaskRoomId',room]]),subs=[],effects=[];
 const storage={getItem:k=>cache.get(k)??null,setItem:(k,v)=>{cache.set(k,v);effects.push(['write',k]);},removeItem:k=>cache.delete(k)};
 const boardStorage=formal?{...storage,readScope:()=>current}:storage;
 Object.assign(window,{localStorage:storage,WorkBoardStorageV1:boardStorage,firebaseConfig:{apiKey:'demo',databaseURL:'http://127.0.0.1:9017'}});
 function retire(){current=null;window.dispatchEvent(new Event('workboard:account-retired'));}
 const sdk={ref:(_db,path)=>path,onValue(path,receive,failed){const s={path,receive,failed,stops:0};subs.push(s);if(subs.length===retireAt)retire();return()=>{s.stops++;if(throwOnStop&&subs[0]===s)throw Error('synthetic disposer failure');};},runTransaction(path,apply){return new Promise(resolve=>{tx={path,apply,resolve};});}};
 const db={},state={connectionMode:'remote-online',db,dbApi:sdk};
 const ctx=vm.createContext({window,document:{getElementById:()=>null},localStorage:storage,boardStorage,ROOM_ID:room,accountScope:formal?scope:null,state,getCurrentUser:()=> 'Demo',createBoardPersonalStickyStore,Event,CustomEvent,URLSearchParams,location:{search:''},TextEncoder,console:{warn(){},error(){}},clearTimeout,setTimeout,
 loadConnection:async()=>({connectBoardFirebaseV1:async()=>delayed?new Promise(resolve=>finishConnection=resolve):{db,sdk}}),loadReader:async()=>({createScopedWorkflowReader})});
 const emit=(s,data)=>s.receive({val:()=>structuredClone(data)});
 const note=newSticky({id:'note1',ownerUid:formal?uid:'u_44656d6f',roomId:room,now:1000}).note;note.content.text='Synthetic private note';
 function sticky(){vm.runInContext(appSource+'\nthis.syncSticky=syncPersonalStickyContextV659;',ctx);ctx.syncSticky();return window.WorkBoardPersonalStickyStoreV659;}
 async function workflow(){
  vm.runInContext(coreSource+"\n window.WorkBoardWorkflowV150={ROOM_ID,scopeCurrent,readScopedV152,ensureRemote,currentUser,userKey,get workflow(){return scopeCurrent()?workflow:normalize({})},raw:()=>workflow};initPromise=initFirebase();})();",ctx);
  vm.runInContext(sideSource+"\n window.WorkBoardWorkflowV152={raw:()=>data,get state(){return scopeCurrent()?remoteState:'error'}};initPromise=initRemote();})();",ctx);
  await tick();return [window.WorkBoardWorkflowV150,window.WorkBoardWorkflowV152];
 }
 return {scope,window,subs,effects,listeners,sticky,workflow,retire,emit,note,ctx,replace:()=>{current={...scope};},invalidate:()=>{current=null;},finish:()=>finishConnection({db,sdk}),transaction:()=>tx};
}
test('formal board retirement releases sticky listener immediately and late snapshots cannot re-open it',()=>{
 const f=fixture(),store=f.sticky(),sub=f.subs[0],seen=[];store.subscribe(s=>seen.push(s));f.emit(sub,{note1:f.note});assert.equal(store.readSnapshot().notes.length,1);
 f.retire();assert.equal(sub.stops,1);assert.equal(seen.at(-1).notes.length,0);assert.equal(seen.at(-1).status,'locked');
 f.emit(sub,{note1:f.note});f.ctx.syncSticky();assert.equal(f.subs.length,1);assert.equal(store.readSnapshot().notes.length,0);
});
test('same UID replacement before retirement event cannot read or save old sticky preferences',()=>{
 const f=fixture(),store=f.sticky();f.emit(f.subs[0],{note1:f.note});assert.equal(store.saveMemoChoice('Demo','personal'),true);f.replace();
 assert.equal(store.saveActivePage(2),false);assert.equal(store.readMemoChoice('Demo'),'business');assert.equal(store.list().length,0);assert.equal(f.subs[0].stops,1);
});
test('a failing sticky disposer still clears note data and prevents duplicate teardown',()=>{
 const f=fixture({throwOnStop:true}),store=f.sticky();f.emit(f.subs[0],{note1:f.note});assert.doesNotThrow(()=>store.destroy());assert.equal(store.readSnapshot().notes.length,0);assert.equal(store.readSnapshot().status,'locked');assert.doesNotThrow(()=>store.destroy());assert.equal(f.subs[0].stops,1);
});
test('retired sticky scope rejects transaction retry and delayed success acknowledgement',async()=>{
 const f=fixture(),store=f.sticky();f.emit(f.subs[0],{note1:f.note});const pending=store.dispatch({type:'sticky.appearance',id:'note1',ownerUid:uid,ownerRoom:room,expectedRevision:1,values:{color:'mint'}});const tx=f.transaction();assert.ok(tx);assert.equal(tx.apply(f.note).appearance.color,'mint');
 f.invalidate();assert.equal(tx.apply(f.note),undefined);tx.resolve({committed:true,snapshot:{val:()=>f.note}});assert.equal((await pending).ok,false);
});
test('retirement during sticky registration releases the just-returned listener',()=>{
 const f=fixture({retireAt:1}),store=f.sticky();assert.equal(f.subs.length,1);assert.equal(f.subs[0].stops,1);assert.equal(store.readSnapshot().status,'locked');
});
test('workflow retirement detaches both readers and the sidecar sync without another data callback',async()=>{
 const f=fixture(),[core,side]=await f.workflow();assert.deepEqual(f.subs.map(s=>s.path),['rooms/room-a/workflowSharedV1','boardPrivateV1/room-a/demo/workflowV1']);
 f.emit(f.subs[0],{dependencies:{task:{other:true}},archives:{task:{archivedAt:1}}});f.emit(f.subs[1],{reminders:{task:{at:2000,note:'Synthetic',updatedAt:1000}},inbox:{e:{taskId:'task',title:'Synthetic'}}});assert.equal(side.state,'ready');assert.equal(core.raw().reminders.demo.task.note,'Synthetic');assert.equal(side.raw().inbox.demo.e.title,'Synthetic');
 f.retire();assert.deepEqual(f.subs.map(s=>s.stops),[1,1]);assert.equal(f.listeners.get('workflow-v150-update').size,0);assert.equal(Object.keys(core.raw().reminders).length,0);assert.equal(Object.keys(side.raw().inbox).length,0);
 const writes=f.effects.length;f.emit(f.subs[1],{inbox:{e:{taskId:'task'}}});f.window.dispatchEvent(new CustomEvent('workflow-v150-update'));assert.equal(f.effects.length,writes);assert.equal(side.state,'error');
});
test('retirement during pending workflow connection cannot create readers',async()=>{
 const f=fixture({delayed:true});await f.workflow();f.retire();f.finish();await tick();assert.equal(f.subs.length,0);assert.equal(f.listeners.get('workflow-v150-update').size,0);
});
test('unsigned sticky and workflow retain their existing listener paths without formal teardown',async()=>{
 const f=fixture({formal:false}),store=f.sticky();await f.workflow();assert.deepEqual(f.subs.map(s=>s.path),['rooms/room-a/personalStickyNotes/u_44656d6f','rooms/room-a/workflowV148','rooms/room-a/workflowV152']);f.emit(f.subs[0],{note1:f.note});f.retire();assert.deepEqual(f.subs.map(s=>s.stops),[0,0,0]);assert.equal(store.readSnapshot().notes.length,1);
});
