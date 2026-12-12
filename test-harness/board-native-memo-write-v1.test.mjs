import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../workspace-memo-v539.js',import.meta.url),'utf8');
const scope={status:'bound',roomId:'demo-room',uid:'alice',displayName:'Alice',role:'editor'};
const base={id:'memo-a',revision:3,title:'Memo',body:'Procedure',category:'\u305d\u306e\u4ed6',tags:['guide'],pinned:false,paperColor:'ivory',createdBy:'Bob',createdAt:100,updatedBy:'Bob',updatedAt:101};
const draft={...base,title:'Changed',updatedBy:'Alice',updatedAt:102,bodyFormat:{text:'Procedure',runs:[{start:0,end:9,flags:1,color:'blue'}]}};
const path='rooms/demo-room/businessMemos/memo-a';
function fixture({current=base,role='editor',online=true,loaded=true,allowed=true,retireBefore=false,retireAfter=false,retry,fail=false}={}){
  const db={},state={roomId:scope.roomId,db,online,memosLoaded:loaded,memos:current?{[current.id]:current}:{}};
  const effects=[],calls=[],writes=[];let live=allowed;
  const root={};vm.runInNewContext(source,{window:root});
  const plain=v=>JSON.parse(JSON.stringify(v));
  const bound={...scope,role};
  const repo=root.WorkBoardMemoPersistenceV539.create({getFeatureState:()=>state,ensureFirebase:async()=>effects.push('connect'),formalScope:bound,canWriteFormal:(candidate,database)=>candidate===bound&&database===db&&live,
    finiteRevision:v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):0,persistLocalMemos:()=>effects.push('local'),renderMemoView:()=>effects.push('paint'),
    firebaseModules:{ref:(d,p)=>{assert.equal(d,db);return p;},runTransaction:async(p,reduce,options)=>{
      calls.push({path:p,applyLocally:options?.applyLocally});await Promise.resolve();if(retireBefore)live=false;if(fail)throw Error('offline');let next=reduce(current);if(retry!==undefined)next=reduce(retry);if(next===undefined)return {committed:false};writes.push(plain(next));if(retireAfter)live=false;return {committed:true,snapshot:{val:()=>next}};
    },update:async(p,patch)=>{calls.push({path:p,patch:plain(patch)});if(fail)throw Error('denied');writes.push(plain(patch));if(retireAfter)live=false;}}});
  return {repo,state,calls,writes,effects};
}
test('formal content edit uses one authoritative record transaction and keeps the original author',async()=>{
  const f=fixture();assert.equal(await f.repo.commit(draft,3),true);assert.deepEqual(f.calls,[{path,applyLocally:false}]);assert.deepEqual(f.writes,[{...draft,revision:4}]);assert.deepEqual(f.effects,[]);assert.deepEqual(f.state.memos['memo-a'],base);
});
test('explicit creation cannot overwrite a revision-zero record or resurrect a deleted edit',async()=>{
  const next={...draft,revision:0,createdBy:'Alice'};const created=fixture({current:null});assert.equal(await created.repo.commit(next,0,{create:true}),true);assert.deepEqual(created.writes,[{...next,revision:1}]);
  const collision=fixture({current:{...base,revision:0}});assert.equal(await collision.repo.commit(next,0,{create:true}),false);assert.equal(collision.writes.length,0);
  const deleted=fixture({current:null});assert.equal(await deleted.repo.commit({...draft,revision:0},0),false);assert.equal(deleted.writes.length,0);
});
test('viewer, closed gate, unread collection and offline formal writes cannot touch legacy storage',async()=>{
  for(const options of [{role:'viewer'},{allowed:false},{loaded:false},{online:false}]){const f=fixture(options);assert.equal(await f.repo.commit(draft,3),false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.writes,[]);assert.deepEqual(f.effects,[]);assert.deepEqual(f.state.memos['memo-a'],base);}
});
test('stale and malformed revisions, changed creator and forged modifier are rejected',async()=>{
  for(const current of [{...base,revision:4},{...base,revision:'3'},{...base,id:'different'}]){const f=fixture({current});assert.equal(await f.repo.commit(draft,3),false);assert.equal(f.writes.length,0);}
  for(const patch of [{createdBy:'Alice'},{createdAt:999},{updatedBy:'Bob'},{id:'../memo-a'}]){const f=fixture();assert.equal(await f.repo.commit({...draft,...patch},3),false);assert.equal(f.writes.length,0);}
  const f=fixture({retry:{...base,revision:4}});assert.equal(await f.repo.commit(draft,3),false);assert.equal(f.writes.length,0);
});
test('formal color-only update preserves original content metadata and sends just color plus revision',async()=>{
  const f=fixture();assert.equal(await f.repo.commit({...base,paperColor:'sky'},3,{colorOnly:true}),true);assert.deepEqual(f.calls,[{path,patch:{paperColor:'sky',revision:4}}]);assert.deepEqual(f.writes,[{paperColor:'sky',revision:4}]);assert.deepEqual(f.effects,[]);
  const stale=fixture({current:{...base,revision:4}});assert.equal(await stale.repo.commit({...base,paperColor:'sky'},3,{colorOnly:true}),false);assert.deepEqual(stale.calls,[]);
  const bad=fixture();assert.equal(await bad.repo.commit({...base,paperColor:'other'},3,{colorOnly:true}),false);assert.deepEqual(bad.calls,[]);
});
test('a delayed retry uses captured input and never commits changed caller data',async()=>{
  const f=fixture(),mutable={...draft,tags:['original']};const pending=f.repo.commit(mutable,3);mutable.tags[0]='later';mutable.title='later';assert.equal(await pending,true);assert.equal(f.writes[0].title,'Changed');assert.deepEqual(f.writes[0].tags,['original']);
});
test('retirement before transaction or after acknowledgement cannot report old-account success',async()=>{
  const a=fixture({retireBefore:true});assert.equal(await a.repo.commit(draft,3),false);assert.equal(a.writes.length,0);
  const b=fixture({retireAfter:true});assert.equal(await b.repo.commit(draft,3),false);assert.equal(b.writes.length,1);
  const c=fixture({retireAfter:true});assert.equal(await c.repo.commit({...base,paperColor:'sky'},3,{colorOnly:true}),false);assert.equal(c.writes.length,1);
});
test('remote errors and closed deletion gate stay fail-closed without local fallback',async()=>{
  const f=fixture({fail:true});assert.equal(await f.repo.commit(draft,3),false);assert.deepEqual(f.effects,[]);assert.deepEqual(f.writes,[]);
  const g=fixture({allowed:false});assert.equal(await g.repo.remove('memo-a',3),false);assert.deepEqual(g.calls,[]);assert.deepEqual(g.effects,[]);
});
