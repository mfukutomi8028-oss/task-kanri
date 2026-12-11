import test from 'node:test';
import assert from 'node:assert/strict';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';
const path='boardPrivateV1/room-a/alice/workflowV1';
const makeView=(layout='list',updatedAt=10)=>({taskLayout:layout,taskGrouping:'deadline',columnSort:{key:'due',direction:'asc',secondaryKey:'priority',secondaryDirection:'desc'},updatedAt});
function fixture({initial=makeView(),enabled=true,ready=true,role='viewer',server=initial}={}){
  const scope=Object.freeze({status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role});
  let current=scope,remote=structuredClone(server);const listeners=new Map(),writes=[],changes=[];
  const sdk={ref:(_,p)=>p,onValue:(p,fn)=>{listeners.set(p,fn);return()=>listeners.delete(p);},runTransaction:async(p,fn,options)=>{
    writes.push({p,options});const old=structuredClone(remote);const next=fn(old);
    if(next===undefined)return {committed:false,snapshot:{val:()=>old}};
    remote=structuredClone(next);return {committed:true,snapshot:{val:()=>structuredClone(remote)}};
  }};
  const api=createScopedWorkflowReader({scope,readScope:()=>current,db:{},sdk,onChange:v=>changes.push(v),canWrite:()=>enabled});
  api.start();if(ready){listeners.get('rooms/room-a/workflowSharedV1')({val:()=>({})});listeners.get(path)({val:()=>initial===null?{}:{savedView:structuredClone(initial)}});}
  return {api,writes,changes,listeners,remote:()=>remote,retire:()=>{current=null;},publish:()=>listeners.get(path)({val:()=>({savedView:structuredClone(remote)})})};
}
test('owner viewer persists only the savedView record; existing listener owns presentation',async()=>{
  const f=fixture(),base=makeView(),next=makeView('board',20),n=f.changes.length;
  assert.deepEqual(await f.api.writeSavedView(next,'Alice',base),{ok:true});
  assert.deepEqual(f.writes,[{p:path+'/savedView',options:{applyLocally:false}}]);assert.deepEqual(f.remote(),next);assert.deepEqual(f.api.read().personal.savedView,base);assert.equal(f.changes.length,n);
  f.publish();assert.deepEqual(f.api.read().personal.savedView,next);assert.equal(f.listeners.size,2);
});
test('creates the owner view from an absent base',async()=>{const f=fixture({initial:null});assert.equal((await f.api.writeSavedView(makeView(),'Alice',null)).ok,true);assert.deepEqual(f.remote(),makeView());});
test('rejects foreign user, retired account, unready and disabled scope',async()=>{
  const next=makeView('board',20),f=fixture();assert.equal((await f.api.writeSavedView(next,'Bob')).ok,false);f.retire();assert.equal((await f.api.writeSavedView(next)).ok,false);assert.equal(f.writes.length,0);
  for(const options of [{enabled:false},{ready:false}]){const x=fixture(options);assert.equal((await x.api.writeSavedView(next)).ok,false);assert.equal(x.writes.length,0);}
});
test('rejects malformed view and unknown fields without transactions',async()=>{
  const f=fixture();for(const value of [null,{...makeView(),taskLayout:'custom'},{...makeView(),extra:1},{...makeView(),columnSort:{...makeView().columnSort,secondaryKey:'due'}},{...makeView(),updatedAt:1.5},{...makeView(),columnSort:{...makeView().columnSort,extra:1}}])assert.equal((await f.api.writeSavedView(value)).ok,false);
  assert.equal(f.writes.length,0);
});
test('stale local base or changed server view does not overwrite remote state',async()=>{
  const stale=makeView('timeline',5),next=makeView('board',20),f=fixture();assert.equal((await f.api.writeSavedView(next,'Alice',stale)).conflict,true);assert.equal(f.writes.length,0);
  const remote=makeView('timeline',15),g=fixture({server:remote});assert.equal((await g.api.writeSavedView(next,'Alice',makeView())).conflict,true);assert.deepEqual(g.remote(),remote);
});
test('malformed existing data is not silently overwritten',async()=>{const f=fixture({initial:{...makeView(),extra:true}});assert.equal((await f.api.writeSavedView(makeView())).ok,false);assert.equal(f.writes.length,0);});
