import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createWorkspaceWriteCoordinator} from '../workspace-write-v538.js';

const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)return '';
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['boardScopeCurrent','readOwnStatusSettings','applyOwnStatusSettings','setStatuses','uniqueStatuses','sanitizeStatus','executeWrite','saveOwnStatusSettings','saveStatusSettings','reorderStatuses','addStatusFromForm','reorderValues','normalizeText','isCompletedStatus','getStatusList','getStatusOwner','sanitizeStatusOwner'].map(extract).join('\n');
const ownPath='boardPrivateV1/room-a/alice/statusSettings';
const done='\u5b8c\u4e86',defaults=['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done];
const base={statuses:['A','B',done],revision:2,updatedAt:10};
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture({formal=true,initial=base,gate='ready',mode='remote-online',behavior}={}){
  const accountScope=formal?Object.freeze({status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'viewer'}):null;
  let scope=accountScope,stored=initial===null?null:plain(initial),context;
  const writes=[],legacy=[],saved=new Map(),toasts=[],errors=[];
  const state={connectionMode:mode,collectionState:{formalWrites:gate,statusSettings:'ready'},statusSettingsRef:ownPath,statusSettingsRevision:initial?.revision??0,statuses:plain(initial?.statuses??defaults),statusesByUser:{Alice:plain(initial?.statuses??defaults)},inFlightOperations:new Map()};
  const input={value:'C'};
  const coordinator=createWorkspaceWriteCoordinator({operationKey:(kind,id)=>kind+':'+id,inFlightOperations:state.inFlightOperations,getConnectionMode:()=>state.connectionMode,setOperationBusy:()=>{},logFailure:()=>{},onNetworkFailure:()=>{},onSettled:()=>{}});
  const emit=value=>context.applyOwnStatusSettings(plain(value));
  const retire=()=>{scope=null;};
  const runTransaction=async(path,update,options)=>{
    writes.push({path,options:plain(options??{})});
    const compute=()=>update(plain(stored));
    const commit=next=>{if(next===undefined)return {committed:false};stored=plain(next);return {committed:true,snapshot:{val:()=>plain(next)}};};
    return behavior?behavior({compute,commit,emit,retire,setStored:v=>{stored=plain(v);},state,input}):commit(compute());
  };
  context=vm.createContext({accountScope,formalStorage:formal,ROOM_ID:'room-a',state,DEFAULT_STATUSES:defaults,COMPLETED_STATUS:done,
    boardStorage:{readScope:()=>scope,setItem:(k,v)=>saved.set(k,v)},getCurrentUser:()=>formal?(scope?.displayName??''):'Alice',statusesKey:()=> 'statuses',statusesByUserKey:()=> 'by-user',
    elements:{newStatusName:input},$:()=>null,syncStatusOptions:()=>{},renderStatusManager:()=>{},scheduleSubscribedRender:()=>{},render:()=>{},toast:(msg,err)=>{toasts.push({msg,err});},showWriteFailure:r=>{errors.push(r?.error);},getStatusesForUser:()=>defaults,getTaskStatusesNotIn:()=>[],
    runTransaction,operationKey:(kind,id)=>kind+':'+id,sharedWriteCoordinator:coordinator,persistMetaFields:async fields=>{legacy.push(plain(fields));return {ok:true};}});
  vm.runInContext(code,context);
  return {state,input,writes,legacy,saved,errors,toasts,emit,retire,stored:()=>stored,add:context.addStatusFromForm,reorder:context.reorderStatuses,save:context.saveStatusSettings};
}

test('formal add writes only owner leaf with revision CAS and does not persist mixed metadata',async()=>{
  const f=fixture();const result=await f.add();
  assert.equal(result.ok,true);assert.equal(f.writes.length,1);assert.equal(f.writes[0].path,ownPath);assert.equal(f.writes[0].options.applyLocally,false);
  assert.deepEqual(f.stored().statuses,['A','B','C',done]);assert.equal(f.stored().revision,3);assert.deepEqual(f.legacy,[]);assert.equal(f.input.value,'');
});
test('first private setting creation uses revision one and preserves built-in statuses',async()=>{
  const f=fixture({initial:null});await f.add();assert.equal(f.writes.length,1);assert.equal(f.stored().revision,1);assert.deepEqual(f.stored().statuses,[...defaults.slice(0,-1),'C',done]);
});
test('formal reorder changes only the private order and preserves membership',async()=>{
  const f=fixture();const result=await f.reorder('B','A');assert.equal(result.ok,true);assert.equal(f.writes.length,1);assert.deepEqual(f.stored().statuses,['B','A',done]);assert.equal(f.stored().revision,3);assert.deepEqual(f.legacy,[]);
});
test('conflicting transaction cannot overwrite a newer list or clear entered text',async()=>{
  const newer={statuses:['A','D',done],revision:3,updatedAt:11};
  const f=fixture({behavior:({compute,commit,emit,setStored})=>{setStored(newer);emit(newer);return commit(compute());}});
  const result=await f.add();assert.equal(result?.ok,false);assert.deepEqual(f.stored(),newer);assert.deepEqual(plain(f.state.statuses),newer.statuses);assert.equal(f.input.value,'C');assert.deepEqual(f.legacy,[]);
});
test('readiness gate and retirement prevent starting a private write',async()=>{
  for(const f of [fixture({gate:'blocked'}),fixture({mode:'local-only'}),fixture()]){
    if(f.state.collectionState.formalWrites==='ready'&&f.state.connectionMode==='remote-online')f.retire();
    const result=await f.add();assert.equal(result?.ok,false);assert.equal(f.writes.length,0);assert.deepEqual(f.legacy,[]);assert.equal(f.input.value,'C');assert.deepEqual(plain(f.state.statuses),base.statuses);
  }
});
test('permission failure preserves form and acknowledged private list',async()=>{
  const f=fixture({behavior:()=>{throw Error('permission-denied');}});const result=await f.add();
  assert.equal(result?.ok,false);assert.equal(result.error,'permission-denied');assert.deepEqual(plain(f.state.statuses),base.statuses);assert.equal(f.input.value,'C');assert.deepEqual(f.legacy,[]);
});
test('late acknowledgement after a newer subscription cannot regress the display',async()=>{
  const newer={statuses:['B','A','C',done],revision:4,updatedAt:20};
  const f=fixture({behavior:({compute,commit,emit,setStored})=>{const result=commit(compute());setStored(newer);emit(newer);return result;}});
  const result=await f.add();assert.equal(result.ok,true);assert.equal(f.writes.length,1);assert.equal(f.state.statusSettingsRevision,4);assert.deepEqual(plain(f.state.statuses),newer.statuses);
});
test('retired account cannot apply an already accepted write acknowledgement',async()=>{
  const f=fixture({behavior:({compute,commit,retire})=>{const result=commit(compute());retire();return result;}});
  const result=await f.add();assert.equal(result?.ok,false);assert.deepEqual(plain(f.state.statuses),base.statuses);assert.equal(f.saved.size,0);assert.equal(f.input.value,'C');
});
test('generic formal save cannot submit implicit or removal-only edits',async()=>{
  const f=fixture();for(const args of [[true],[true,['A',done]]]){const result=await f.save(...args);assert.equal(result?.ok,false);}
  assert.equal(f.writes.length,0);assert.deepEqual(f.legacy,[]);assert.deepEqual(plain(f.state.statuses),base.statuses);
});
