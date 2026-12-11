import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {encodeSharedTemplates,decodeSharedTemplates} from '../board-shared-templates-v1.mjs';
import {decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch} from '../board-shared-labels-v1.mjs';

// Run the actual startup and status reducers, substituting only the external SDK,
// storage and UI effects. BOARD_SOURCE permits testing verified source excerpts.
const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)return '';
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['boardScopeCurrent','todoCollectionPath','applyBoardMetaSnapshot','readOwnStatusSettings','applyOwnStatusSettings','setupFirebase','markCollectionReady','markCollectionError','setStatuses','uniqueStatuses','sanitizeStatus'].map(extract).join('\n');
const sharedPath='rooms/room-a/meta/sharedV1',ownPath='boardPrivateV1/room-a/alice/statusSettings';
const defaults=['未着手','対応中','確認待ち','保留','完了'];
const privateRecord={statuses:['My custom','完了'],revision:3,updatedAt:12};
const sharedRecord={users:{n_alice:{name:'Alice',position:0},n_bob:{name:'Bob',position:1}},userColors:{n_alice:{name:'Alice',color:'#123456'}},categories:{n_it:{name:'IT',position:0}},taskTemplates:{t_t:{id:'t',name:'Template',title:'Title',priority:'\u4e2d',category:'IT',tags:'',description:'',checklist:'',position:0}},roomName:'Synthetic',roomNameUpdatedAt:12,_revisions:{roomName:2}};
function fixture(){
  const accountScope=Object.freeze({status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor'});
  let scope=accountScope;
  const state={connectionMode:'initializing',firebaseReady:false,collectionState:{tasks:'loading',schedules:'loading',knowledge:'loading',todos:'loading',meta:'loading',statusSettings:'loading',formalWrites:'blocked'},metaRevisions:{},statusSettingsRevision:0,statusesByUser:{},statuses:[...defaults]};
  const subscriptions=new Map(),saved=new Map(),localReads=[],writes=[],paints=[];
  const sdk={ref:(_,path)=>path,onValue:(path,receive,fail)=>{assert.ok(!subscriptions.has(path),'duplicate listener');subscriptions.set(path,{receive,fail});return ()=>subscriptions.delete(path);}};
  const context=vm.createContext({encodeSharedTemplates,decodeSharedTemplates,decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch,accountScope,formalStorage:true,ROOM_ID:'room-a',state,DEFAULT_STATUSES:defaults,COMPLETED_STATUS:'完了',DEFAULT_COLORS:{},
    window:{firebaseConfig:{apiKey:'synthetic',databaseURL:'https://example.invalid'}},boardStorage:{readScope:()=>scope,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},
    connectBoardFirebaseV1:async()=>({db:{},sdk}),setConnectionMode:(mode,detail)=>{state.connectionMode=mode;state.connectionDetail=detail;},
    setUsers:v=>{state.users=structuredClone(v);},setUserColors:v=>{state.userColors=structuredClone(v);},setCategories:v=>{state.categories=structuredClone(v);},setTaskTemplates:v=>{state.taskTemplates=structuredClone(v);},
    setStatusesByUser:v=>{state.statusesByUser=structuredClone(v);},getStatusOwner:()=>scope?.displayName||'',statusesKey:owner=>'status:'+owner,statusesByUserKey:()=> 'status-by-user',roomNameKey:()=> 'room-name',syncRoomUi:()=>{},
    $:()=>null,elements:{},syncStatusOptions:()=>{},renderStatusManager:()=>{},saveStatusSettings:()=>writes.push('status'),render:()=>paints.push('immediate'),scheduleSubscribedRender:()=>paints.push('scheduled'),
    mergeSubscribedCollection:()=>{},syncScheduleReminderWatcher:()=>{},applyTodoSync:()=>{},
    loadLocalTasks:()=>localReads.push('tasks'),loadLocalSchedules:()=>localReads.push('schedules'),loadLocalKnowledge:()=>localReads.push('knowledge'),loadLocalTodos:()=>localReads.push('todos'),todosKey:()=> 'todos',console:{warn:()=>{}},
    ref:undefined,get:undefined,onValue:undefined,set:undefined,update:undefined,push:undefined,remove:undefined,serverTimestamp:undefined,runTransaction:undefined});
  vm.runInContext(code,context);
  const listener=path=>{const sub=subscriptions.get(path);assert.ok(sub,'missing scoped listener: '+path);return sub;};
  return {state,subscriptions,saved,localReads,writes,paints,setup:context.setupFirebase,retire:()=>{scope=null;},emit:(path,value)=>listener(path).receive({val:()=>value}),fail:path=>listener(path).fail(new Error('permission-denied'))};
}

test('formal metadata uses one shared listener and one owner listener, never the mixed parent',async()=>{
  const f=fixture();await f.setup();
  assert.deepEqual([...f.subscriptions.keys()].sort(),[sharedPath,ownPath,'rooms/room-a/tasks','rooms/room-a/schedules','rooms/room-a/knowledge','boardPrivateV1/room-a/alice/todos'].sort());
});
test('shared metadata updates existing presentation state and only shared field revisions',async()=>{
  const f=fixture();await f.setup();f.emit(sharedPath,sharedRecord);
  assert.deepEqual(f.state.users,['Alice','Bob']);assert.deepEqual(f.state.categories,['IT']);assert.equal(f.state.roomName,'Synthetic');assert.equal(f.state.metaRevisions.roomName,2);
  assert.equal(f.state.collectionState.meta,'ready');assert.equal(f.state.collectionState.statusSettings,'loading');
  assert.deepEqual(f.writes,[]);assert.ok(f.paints.includes('scheduled'));
});
test('unexpected legacy private fields or revision names in shared metadata are rejected before applying',async()=>{
  const f=fixture();await f.setup();f.emit(ownPath,privateRecord);
  for(const bad of [{...sharedRecord,roomName:'Rejected',statusesByUser:{Bob:['Secret']}},{...sharedRecord,roomName:'Rejected',_revisions:{statuses:1}}]){
    f.emit(sharedPath,bad);assert.equal(f.state.collectionState.meta,'error');assert.notEqual(f.state.roomName,'Rejected');
    assert.deepEqual(JSON.parse(JSON.stringify(f.state.statuses)),privateRecord.statuses);
  }
});
test('private status settings retain canonical order and only the approved owner',async()=>{
  const f=fixture();await f.setup();f.emit(ownPath,privateRecord);
  assert.deepEqual(JSON.parse(JSON.stringify(f.state.statuses)),privateRecord.statuses);assert.equal(f.state.statusSettingsRevision,3);
  assert.deepEqual(Object.keys(f.state.statusesByUser),['Alice']);assert.deepEqual(JSON.parse(f.saved.get('status:Alice')),privateRecord.statuses);assert.deepEqual(f.writes,[]);
});
test('denied, absent, or malformed private settings cannot restore a previous private snapshot',async()=>{
  const f=fixture();await f.setup();
  for(const bad of [null,{...privateRecord,statuses:['not canonical']},{...privateRecord,owner:'Bob'}]){
    f.emit(ownPath,privateRecord);f.emit(ownPath,bad);
    assert.deepEqual(JSON.parse(JSON.stringify(f.state.statuses)),defaults);assert.equal(f.state.statusSettingsRevision,0);
    assert.equal(f.state.collectionState.statusSettings,bad===null?'ready':'error');
  }
  f.emit(ownPath,privateRecord);f.fail(ownPath);
  assert.deepEqual(JSON.parse(JSON.stringify(f.state.statuses)),defaults);assert.equal(f.state.statusSettingsRevision,0);assert.equal(f.state.collectionState.statusSettings,'error');assert.deepEqual(f.localReads,[]);
});
test('late shared and private callbacks after account retirement cannot change the document',async()=>{
  const f=fixture();await f.setup();f.retire();f.emit(sharedPath,sharedRecord);f.emit(ownPath,privateRecord);
  assert.equal(f.state.roomName,undefined);assert.equal(f.state.statusSettingsRevision,0);assert.equal(f.saved.size,0);
});
test('completed reads still cannot enable writes before the formal writer contract is connected',async()=>{
  const f=fixture();await f.setup();f.emit(sharedPath,sharedRecord);f.emit(ownPath,privateRecord);
  for(const path of ['rooms/room-a/tasks','rooms/room-a/schedules','rooms/room-a/knowledge','boardPrivateV1/room-a/alice/todos'])f.emit(path,{});
  assert.equal(f.state.firebaseReady,false);assert.equal(f.state.collectionState.formalWrites,'blocked');assert.equal(f.state.connectionMode,'remote-loading');assert.match(f.state.connectionDetail,/保存準備中/);
});
