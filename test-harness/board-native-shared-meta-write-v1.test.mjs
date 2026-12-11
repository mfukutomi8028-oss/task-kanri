import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {encodeSharedTemplates,decodeSharedTemplates} from '../board-shared-templates-v1.mjs';
import {decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch} from '../board-shared-labels-v1.mjs';
import {createWorkspaceWriteCoordinator} from '../workspace-write-v538.js';
const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)return '';
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['boardScopeCurrent','executeWrite','planSharedMetaWrite','persistScopedMetaFields','persistMetaFields','applyCommittedMeta','sanitizeUser','sanitizeCategory','normalizeText','isSafeColor'].map(extract).join('\n');
const path='rooms/room-a/meta/sharedV1';
const fields={categories:['IT','Network'],categoriesUpdatedAt:12};
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture({role='editor',gate='ready',mode='remote-online',behavior}={}){
  const accountScope=Object.freeze({status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role});
  let scope=accountScope;
  const state={connectionMode:mode,collectionState:{formalWrites:gate,meta:'ready'},metaRef:path,metaRevisions:{categories:3,categoriesUpdatedAt:3,roomName:2},users:['Alice','Bob'],categories:['IT'],sharedMetaBaseline:{users:['Alice','Bob'],categories:['IT']},inFlightOperations:new Map()};
  const calls=[],legacy=[];
  const coordinator=createWorkspaceWriteCoordinator({operationKey:(kind,id)=>kind+':'+id,inFlightOperations:state.inFlightOperations,getConnectionMode:()=>state.connectionMode,setOperationBusy:()=>{},logFailure:()=>{},onNetworkFailure:()=>{},onSettled:()=>{}});
  const update=async(target,patch)=>{calls.push({target,patch:plain(patch)});if(behavior)await behavior({state,retire:()=>{scope=null;},patch});};
  const runTransaction=async(target,fn)=>{legacy.push(target);const next=fn({_revisions:state.metaRevisions});return {committed:!!next,snapshot:{val:()=>next}};};
  const context=vm.createContext({encodeSharedTemplates,decodeSharedTemplates,decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch,accountScope,formalStorage:true,ROOM_ID:'room-a',state,boardStorage:{readScope:()=>scope},update,runTransaction,normalizeRevision:v=>Number.isSafeInteger(v)&&v>=0?v:0,operationKey:(kind,id)=>kind+':'+id,sharedWriteCoordinator:coordinator,applyCommittedResult:()=>{}});
  vm.runInContext(code,context);
  return {state,calls,legacy,save:context.persistMetaFields,retire:()=>{scope=null;}};
}
test('editor sends one atomic category patch with both revisions at the scoped reference',async()=>{
  const f=fixture();const result=await f.save(fields);
  assert.equal(result.ok,true);assert.deepEqual(f.calls,[{target:path,patch:{'categories/n_it':{name:'IT',position:0},'categories/n_network':{name:'Network',position:1},categoriesUpdatedAt:12,'_revisions/categories':4,'_revisions/categoriesUpdatedAt':4}}]);assert.deepEqual(f.legacy,[]);assert.equal(f.state.metaRevisions.categories,3);
});
test('private or incomplete fields and category removal cannot enter ordinary shared writes',async()=>{
  const f=fixture();for(const data of [{statuses:['secret'],statusesUpdatedAt:12},{categories:['IT']},{categories:['Network'],categoriesUpdatedAt:12},{...fields,roomName:'mixed',roomNameUpdatedAt:12}])assert.equal((await f.save(data)).ok,false);
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.legacy,[]);
});
test('viewer cannot edit shared settings and editor cannot edit roster or room',async()=>{
  const viewer=fixture({role:'viewer'}),editor=fixture();
  assert.equal((await viewer.save(fields)).ok,false);
  for(const data of [{roomName:'New room',roomNameUpdatedAt:12},{users:['Alice','Bob','Carol'],userColors:{Carol:'#123456'},usersUpdatedAt:12}])assert.equal((await editor.save(data)).ok,false);
  assert.deepEqual(viewer.calls,[]);assert.deepEqual(editor.calls,[]);assert.deepEqual(editor.legacy,[]);
});
test('admin can edit room and add roster display label without membership write',async()=>{
  const f=fixture({role:'admin'});
  assert.equal((await f.save({roomName:'New room',roomNameUpdatedAt:12})).ok,true);
  assert.equal((await f.save({users:['Alice','Bob','Carol'],userColors:{Carol:'#123456'},usersUpdatedAt:12})).ok,true);
  assert.deepEqual(f.calls.map(c=>c.target),[path,path]);assert.deepEqual(f.calls[0].patch,{roomName:'New room',roomNameUpdatedAt:12,'_revisions/roomName':3,'_revisions/roomNameUpdatedAt':1});
  assert.deepEqual([f.calls[1].patch['users/n_alice'],f.calls[1].patch['users/n_bob'],f.calls[1].patch['users/n_carol']],[{name:'Alice',position:0},{name:'Bob',position:1},{name:'Carol',position:2}]);assert.deepEqual(f.legacy,[]);
  assert.equal((await f.save({users:['Alice'],userColors:{},usersUpdatedAt:12})).ok,false);
});
test('editor template write rejects unknown nested fields',async()=>{
  const f=fixture();const template={id:'t1',name:'Name',title:'Title',priority:'high',category:'IT',tags:'',description:'',checklist:''};
  assert.equal((await f.save({taskTemplates:[{...template,secret:'private'}],taskTemplatesUpdatedAt:12})).ok,false);
  assert.equal((await f.save({taskTemplates:[{...template,priority:'\u9ad8'}],taskTemplatesUpdatedAt:12})).ok,true);
  assert.deepEqual(f.calls[0].patch.taskTemplates,{t_t1:{...template,priority:'\u9ad8',position:0}});assert.deepEqual(f.legacy,[]);
});
test('blocked, local-only and retired scope cannot write',async()=>{
  for(const f of [fixture({gate:'blocked'}),fixture({mode:'local-only'}),fixture()]){
    if(f.state.collectionState.formalWrites==='ready'&&f.state.connectionMode==='remote-online')f.retire();assert.equal((await f.save(fields)).ok,false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.legacy,[]);
  }
});
test('capture detached draft and revision before the write is queued',async()=>{
  const f=fixture();const draft=plain(fields);const pending=f.save(draft);draft.categories.push('Mutated');f.state.metaRevisions.categories=9;
  assert.equal((await pending).ok,false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.legacy,[]);
  const g=fixture();const pending2=g.save(draft);draft.categories.push('Too late');assert.equal((await pending2).ok,true);assert.deepEqual([g.calls[0].patch['categories/n_it'],g.calls[0].patch['categories/n_network'],g.calls[0].patch['categories/n_mutated']],[{name:'IT',position:0},{name:'Network',position:1},{name:'Mutated',position:2}]);
});
test('reject exhausted or malformed revision and invalid draft before remote write',async()=>{
  const f=fixture();f.state.metaRevisions.categories=Number.MAX_SAFE_INTEGER;assert.equal((await f.save(fields)).ok,false);
  f.state.metaRevisions.categories='3';assert.equal((await f.save(fields)).ok,false);
  f.state.metaRevisions.categories=3;assert.equal((await f.save({categories:['IT','IT'],categoriesUpdatedAt:12})).ok,false);assert.deepEqual(f.calls,[]);
});
test('remote rejection or retirement after remote acceptance cannot acknowledge stale state',async()=>{
  for(const behavior of [()=>{throw Error('permission-denied');},({retire})=>retire()]){
    const f=fixture({behavior});assert.equal((await f.save(fields)).ok,false);assert.equal(f.calls.length,1);assert.equal(f.state.metaRevisions.categories,3);assert.deepEqual(f.legacy,[]);
  }
});
