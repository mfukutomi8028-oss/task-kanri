import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../workspace-memo-v539.js',import.meta.url),'utf8');
const base={id:'memo-a',revision:3,title:'Memo',body:'Procedure',category:'\u305d\u306e\u4ed6',tags:['guide'],pinned:false,paperColor:'ivory',createdBy:'Bob',createdAt:100,updatedBy:'Bob',updatedAt:101};
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const patch={'rooms/room-a/businessMemos/memo-a':null,'rooms/room-a/memoDeletionV1/memo-a':{memoRevision:3,deletedBy:'Alice',deletedAt:200}};
function fixture({current=base,bound=scope,online=true,loaded=true,allowed=true,roomId='room-a',retireAfter=false,fail=false}={}){
  const db={},state={db,roomId,online,memosLoaded:loaded,memos:current?{[current.id]:structuredClone(current)}:{}};
  const effects=[],calls=[];let live=allowed;
  const root={};vm.runInNewContext(source,{window:root,Date:{now:()=>200}});
  const repo=root.WorkBoardMemoPersistenceV539.create({getFeatureState:()=>state,ensureFirebase:async()=>effects.push('connect'),formalScope:bound,canWriteFormal:(candidate,database)=>candidate===bound&&database===db&&live,
    finiteRevision:v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):0,persistLocalMemos:()=>effects.push('local'),renderMemoView:()=>effects.push('paint'),
    firebaseModules:{ref:(d,p)=>{assert.equal(d,db);return p??'root';},runTransaction:async()=>{effects.push('transaction');throw Error('unexpected transaction');},update:async(p,value)=>{calls.push({path:p,patch:JSON.parse(JSON.stringify(value))});if(fail)throw Error('denied');if(retireAfter)live=false;}}});
  return {repo,state,calls,effects};
}
test('confirmed formal memo deletion uses one exact update without local state mutation',async()=>{
  const f=fixture();assert.equal(await f.repo.remove('memo-a',3),true);assert.deepEqual(f.calls,[{path:'root',patch}]);assert.deepEqual(f.effects,[]);assert.deepEqual(f.state.memos['memo-a'],base);
});
test('stale or malformed revisions, missing records and unsafe IDs do not send any write',async()=>{
  for(const [options,id,revision] of [[{current:null},'memo-a',3],[{current:{...base,revision:4}},'memo-a',3],[{current:{...base,revision:'3'}},'memo-a',3],[{},'memo-a','3'],[{current:{...base,revision:0}},'memo-a',0],[{current:{...base,id:'bad/key'}},'bad/key',3],[{},'constructor',3]]){
    const f=fixture(options);assert.equal(await f.repo.remove(id,revision),false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.effects,[]);
  }
});
test('viewer, offline, retired, wrong room and unread collection remain fail-closed',async()=>{
  for(const options of [{bound:{...scope,role:'viewer'}},{bound:{...scope,status:'retired'}},{online:false},{loaded:false},{allowed:false},{roomId:'other'}]){
    const f=fixture(options);assert.equal(await f.repo.remove('memo-a',3),false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.effects,[]);
  }
});
test('remote rejection or retired acknowledgement never retries or falls back',async()=>{
  for(const options of [{fail:true},{retireAfter:true}]){
    const f=fixture(options);assert.equal(await f.repo.remove('memo-a',3),false);assert.deepEqual(f.calls,[{path:'root',patch}]);assert.deepEqual(f.effects,[]);assert.deepEqual(f.state.memos['memo-a'],base);
  }
});
