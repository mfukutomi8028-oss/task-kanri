import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';
const coreSource=readFileSync(process.env.CORE_SOURCE||new URL('../workflow-core-v150.js',import.meta.url),'utf8');
const sideSource=readFileSync(process.env.SIDE_SOURCE||new URL('../workflow-v152.js',import.meta.url),'utf8');
function extract(source,name){
  const m=new RegExp(`^  (?:async )?function ${name}\\(`,'m').exec(source);
  if(!m)return '';
  const e=source.slice(m.index+1).search(/\n  (?:(?:async )?function |const |let |load\(\)|Base\.writeReminder|window\.|Object\.defineProperties)/);
  return source.slice(m.index,e<0?source.length:m.index+1+e).trimEnd();
}
const coreNames=['retireScopedWorkflow','scopeCurrent','currentUser','userKey','reminderFor','remindersFor','applyScopedWorkflowSnapshot','readScopedV152','initFirebase','ensureRemote','dependencyState','dependencyStateReady','emit','load','stageSavedView','writeScopedShared','writeScopedPersonal'];
const sideNames=['retireScopedSidecar','scopeCurrent','initRemote','ensureRemote','inboxFor','currentUser','users','emit','load','writeReminder','writeInboxEvent','markInboxRead','markAllInboxRead','archiveTask','unarchiveTask','markDuplicate'];
const coreCode=coreNames.map(n=>extract(coreSource,n)).join('\n').replaceAll('await import(','await loadModule(');
const sideCode=sideNames.map(n=>extract(sideSource,n)).join('\n');
const plain=value=>JSON.parse(JSON.stringify(value));
const scope=Object.freeze({status:'bound',uid:'alice-uid',roomId:'room-a',displayName:'Alice',role:'editor'});
const sharedPath='rooms/room-a/workflowSharedV1',ownPath='boardPrivateV1/room-a/alice-uid/workflowV1';
const oldCore='rooms/room-a/workflowV148',oldSide='rooms/room-a/workflowV152';
function fixture({formal=true,config=true}={}){
  let active=scope;
  const subs=new Map(),events=new Map(),closed=[],writes=[],persisted=[];
  const store={getItem:key=>key==='systemTaskUser'?'Alice':key==='core-cache'?JSON.stringify({reminders:{Bob:{t2:{note:'Legacy private'}}}}):key==='side-cache'?JSON.stringify({inbox:{Bob:{i2:{title:'Legacy private'}}}}):null};
  if(formal)store.readScope=()=>active;
  const win={WorkBoardStorageV1:formal?store:undefined,firebaseConfig:config?{apiKey:'test',databaseURL:'test'}:{},dispatchEvent:event=>{for(const fn of events.get(event.type)||[])fn(event);},addEventListener:(name,fn)=>{events.set(name,[...(events.get(name)||[]),fn]);},removeEventListener:(name,fn)=>{events.set(name,(events.get(name)||[]).filter(x=>x!==fn));}};
  const sdk={ref:(_,path)=>path,onValue:(path,receive,failed)=>{assert.ok(!subs.has(path));subs.set(path,{receive,failed});return ()=>closed.push(path);}};
  const customEvent=class{constructor(type){this.type=type;}};
  const normalizeCore=value=>({dependencies:value.dependencies||{},relations:value.relations||{},savedViews:value.savedViews||{},reminders:value.reminders||{}});
  const normalizeSide=value=>({inbox:value.inbox||{},archives:value.archives||{},duplicates:value.duplicates||{}});
  const common={formal,formalStore:formal?store:undefined,accountScope:formal?scope:null,window:win,ROOM_ID:'room-a',boardStorage:()=>win.WorkBoardStorageV1||store,CustomEvent:customEvent,safeJson:(v,f)=>{try{return JSON.parse(v)}catch{return f;}},console:{warn:()=>{}},remote:null,remoteState:'loading',initPromise:null,scopedRetired:false,stopScopedSync:null,document:{getElementById:()=>null}};
  const core=vm.createContext({...common,scopedReader:null,notify:()=>{},workflow:normalizeCore({}),normalize:normalizeCore,cacheKey:'core-cache',persist:()=>persisted.push('core'),sanitize:v=>String(v||'default'),normalizeSavedViewValue:v=>v,hasRemoteConfig:()=>config,
    loadModule:async path=>path.includes('connection')?{connectBoardFirebaseV1:async()=>({db:{},sdk})}:{createScopedWorkflowReader}});
  vm.runInContext(coreCode,core);core.load();
  const Base={ensureRemote:core.ensureRemote,dependencyState:core.dependencyState,currentUser:core.currentUser,userKey:core.userKey,scopeCurrent:core.scopeCurrent,readScopedV152:core.readScopedV152,writeScopedShared:core.writeScopedShared,writeScopedPersonal:core.writeScopedPersonal};
  const adapter={write:async()=>{writes.push('legacy');return {ok:true};},archive:async()=>{writes.push('legacy');return {ok:true};},restore:async()=>{writes.push('legacy');return {ok:true};}};
  const side=vm.createContext({...common,Base,data:normalizeSide({}),normalize:normalizeSide,cacheKey:'side-cache',persist:()=>persisted.push('side'),userKey:core.userKey,normalizeReadAt:v=>Number(v||0),reminderPersistence:adapter,inboxEventPersistence:adapter,inboxReadPersistence:adapter,archivePersistence:adapter,duplicateMetadata:adapter});
  vm.runInContext(sideCode,side);side.load();
  return {core,side,subs,closed,writes,persisted,retire:()=>{active=null;},async start(){await Promise.all([core.ensureRemote(),side.ensureRemote()]);},emit:(path,value)=>{const s=subs.get(path);assert.ok(s,'missing '+path);s.receive({val:()=>value});},fail:path=>subs.get(path).failed(Error('permission-denied'))};
}
test('formal workflow startup replaces both legacy root subscriptions with only shared and own partitions',async()=>{
  const f=fixture();await f.start();assert.deepEqual([...f.subs.keys()],[sharedPath,ownPath]);assert.equal(await f.core.ensureRemote(),null);assert.equal(await f.side.ensureRemote(),null);assert.equal(f.core.dependencyStateReady(),false);
});
test('formal snapshots populate both existing sidecars and bind personal data to exact own UID',async()=>{
  const f=fixture();await f.start();f.emit(sharedPath,{dependencies:{t1:{t2:true}},relations:{t1:{t3:true}},archives:{t1:{archivedAt:1}},duplicates:{t2:{targetId:'t1'}}});f.emit(ownPath,{reminders:{t1:{at:10}},inbox:{i1:{taskId:'t1'}},savedView:{taskLayout:'list'}});
  assert.equal(f.core.dependencyStateReady(),true);assert.equal(f.side.remoteState,'ready');assert.equal(f.core.userKey(),'alice-uid');assert.deepEqual(plain(f.core.workflow.savedViews),{'origin-alice-uid':{taskLayout:'list'}});assert.deepEqual(plain(f.core.remindersFor()),{t1:{at:10}});assert.deepEqual(plain(f.core.remindersFor('Bob')),{});assert.deepEqual(plain(f.side.inboxFor()),{i1:{taskId:'t1'}});assert.deepEqual(plain(f.side.inboxFor('Bob')),{});assert.deepEqual(plain(f.side.data.archives),{t1:{archivedAt:1}});
});
test('formal denied/missing configuration cannot recover mixed cache or enable local-only writes',async()=>{
  const f=fixture({config:false});assert.deepEqual(plain(f.core.workflow.reminders),{});assert.deepEqual(plain(f.side.data.inbox),{});await f.start();assert.equal(f.core.dependencyState(),'error');assert.equal(f.side.remoteState,'error');assert.equal(f.core.dependencyStateReady(),false);assert.equal(f.subs.size,0);
});
test('formal writer entry points are closed without optimistic local/cache writes or legacy network adapters',async()=>{
  const f=fixture();await f.start();f.emit(sharedPath,{});f.emit(ownPath,{inbox:{i1:{taskId:'t1',readAt:0}}});const before=f.persisted.length;assert.equal(f.core.stageSavedView('origin-alice-uid',{taskLayout:'list'}),false);
  for(const result of [await f.side.writeReminder('t1',{at:10}),await f.side.writeInboxEvent('Bob','i1',{}),await f.side.markInboxRead('i1'),await f.side.markAllInboxRead(),await f.side.archiveTask('t1'),await f.side.unarchiveTask('t1'),await f.side.markDuplicate('t1','t2')])assert.equal(result.ok,false);
  assert.equal(f.persisted.length,before);assert.deepEqual(f.writes,[]);
});
test('permission error clears personal data and retirement blocks late callbacks and identity access',async()=>{
  const f=fixture();await f.start();f.emit(sharedPath,{archives:{t1:{archivedAt:1}}});f.emit(ownPath,{reminders:{t1:{at:10}},inbox:{i1:{taskId:'t1'}}});f.fail(ownPath);assert.deepEqual(plain(f.core.remindersFor()),{});assert.deepEqual(plain(f.side.inboxFor()),{});assert.equal(f.core.dependencyState(),'error');f.retire();f.emit(sharedPath,{archives:{t2:{archivedAt:2}}});assert.equal(f.core.currentUser(),'');assert.deepEqual(plain(f.core.remindersFor()),{});assert.deepEqual(plain(f.side.inboxFor()),{});assert.deepEqual(f.closed,[sharedPath,ownPath]);
});
test('unsigned board retains original two subscriptions, display label keys and legacy writer',async()=>{
  const f=fixture({formal:false});await f.start();assert.deepEqual([...f.subs.keys()],[oldCore,oldSide]);assert.equal(f.core.userKey(),'Alice');assert.equal((await f.side.writeReminder('t1',{at:10})).ok,true);assert.deepEqual(f.writes,['legacy']);
});
test('personal refusals stay visible unless the caller explains the exact refusal itself',async()=>{
  for(const [kind,args,result,shown] of [
    ['reminder',['t1',null,'Alice',null],{ok:false,error:'permission-denied'},1],
    ['reminder',['t1',null,'Alice',null,{silent:true}],{ok:false,error:'permission-denied'},0],
    ['saved-view',[{},'Alice',null,{silentConflict:true}],{ok:false,conflict:true},0],
    ['saved-view',[{},'Alice',null,{silentConflict:true}],{ok:false,error:'permission-denied'},1]]){
    const f=fixture(),received=[],shownMessages=[];await f.start();
    const command=async(...values)=>{received.push(values);return result;};
    f.core.scopedReader={writeReminder:command,writeSavedView:command,dispose:()=>{}};f.core.notify=message=>shownMessages.push(message);
    assert.deepEqual(plain(await f.core.writeScopedPersonal(kind,...args)),result);
    assert.equal(received[0].length,kind==='saved-view'?3:4,'Presentation options never reach the database command');
    assert.equal(shownMessages.length,shown);
  }
});
