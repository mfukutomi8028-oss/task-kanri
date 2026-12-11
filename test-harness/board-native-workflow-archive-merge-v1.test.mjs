import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';
const path='rooms/room-a/workflowSharedV1',privatePath='boardPrivateV1/room-a/alice/workflowV1';
const scopeFor=role=>Object.freeze({status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role});
const archived={archivedAt:50,archivedBy:'Alice',reason:'manual'};
const oldTask={id:'a',status:'\u5b8c\u4e86',completedAt:1,revision:2};
function fixture({shared={},server=shared,task=oldTask,role='editor',enabled=true,ready=true,retireAfter=false}={}){
  const scope=scopeFor(role);let active=scope,remote=structuredClone(server);const listeners=new Map(),writes=[],changes=[];
  const sdk={ref:(_,p)=>p,onValue:(p,receive)=>{listeners.set(p,receive);return()=>listeners.delete(p);},runTransaction:async(p,fn,options)=>{
    writes.push({p,options});const id=p.slice((path+'/archives/').length),previous=structuredClone(remote.archives?.[id]??null),next=fn(previous);
    if(next===undefined)return {committed:false,snapshot:{val:()=>previous}};
    if(next===null){if(remote.archives)delete remote.archives[id];if(remote.archives&&!Object.keys(remote.archives).length)delete remote.archives;}else{remote.archives??={};remote.archives[id]=structuredClone(next);}
    if(retireAfter)active=null;
    return {committed:true,snapshot:{val:()=>structuredClone(next)}};
  }};
  const api=createScopedWorkflowReader({scope,readScope:()=>active,db:{},sdk,onChange:value=>changes.push(value),canWrite:()=>enabled,readTaskRecord:id=>id==='a'?task:null});
  api.start();if(ready){listeners.get(path)({val:()=>structuredClone(shared)});listeners.get(privatePath)({val:()=>({})});}
  const call=(cmd,...args)=>{assert.equal(typeof api[cmd],'function','Missing scoped '+cmd+' command');return api[cmd](...args);};
  return {api,call,writes,changes,listeners,remote:()=>remote,publish:()=>listeners.get(path)({val:()=>structuredClone(remote)})};
}
test('manual archive writes only the completed task archive record; listener owns presentation',async()=>{
  const f=fixture({shared:{relations:{a:{b:true}}}}),count=f.changes.length;
  assert.equal((await f.call('archiveTask','a','manual',null)).ok,true);
  assert.deepEqual(f.writes,[{p:path+'/archives/a',options:{applyLocally:false}}]);
  assert.equal(f.remote().archives.a.archivedBy,'Alice');assert.equal(f.remote().archives.a.reason,'manual');assert.ok(f.remote().archives.a.archivedAt>0);
  assert.deepEqual(f.remote().relations,{a:{b:true}});assert.equal(f.changes.length,count);assert.equal(f.api.read().shared.archives,undefined);f.publish();assert.deepEqual(f.api.read().shared,f.remote());assert.equal(f.listeners.size,2);
});
test('restore removes exactly the expected manual archive without altering unrelated data',async()=>{
  const f=fixture({shared:{archives:{a:archived,b:archived},duplicates:{c:{targetId:'b'}}}});
  assert.equal((await f.call('unarchiveTask','a',archived)).ok,true);
  assert.deepEqual(f.remote(),{archives:{b:archived},duplicates:{c:{targetId:'b'}}});
});
test('duplicate metadata and duplicate reason cannot be restored by ordinary archive operations',async()=>{
  for(const shared of [{archives:{a:archived},duplicates:{a:{targetId:'b'}}},{archives:{a:{...archived,reason:'duplicate'}}}]){
    const f=fixture({shared});assert.equal((await f.call('unarchiveTask','a',shared.archives.a)).ok,false);assert.equal(f.writes.length,0);
  }
  const f=fixture({task:{...oldTask,duplicateOf:'b'}});assert.equal((await f.call('archiveTask','a','manual',null)).ok,false);assert.equal(f.writes.length,0);
});
test('archive refuses missing and active tasks, malformed records, reserved reasons and premature auto archive',async()=>{
  for(const opts of [{task:null},{task:{...oldTask,status:'active'}}]){const f=fixture(opts);assert.equal((await f.call('archiveTask','a','manual',null)).ok,false);assert.equal(f.writes.length,0);}
  const f=fixture({task:{...oldTask,completedAt:Date.now()}});for(const reason of ['duplicate','unknown','auto'])assert.equal((await f.call('archiveTask','a',reason,null)).ok,false);assert.equal(f.writes.length,0);
  const g=fixture({shared:{archives:{a:{...archived,extra:1}}}});assert.equal((await g.call('unarchiveTask','a')).ok,false);assert.equal(g.writes.length,0);
  const h=fixture();assert.equal((await h.call('archiveTask','a','auto',null)).ok,true);
});
test('stale local expectation and concurrently changed archive are not overwritten',async()=>{
  const f=fixture({shared:{archives:{a:archived}}});assert.equal((await f.call('unarchiveTask','a',null)).conflict,true);assert.equal(f.writes.length,0);
  const newer={...archived,archivedAt:51},g=fixture({shared:{archives:{a:archived}},server:{archives:{a:newer}}});assert.equal((await g.call('unarchiveTask','a',archived)).conflict,true);assert.deepEqual(g.remote(),{archives:{a:newer}});
});
test('archive is unavailable to viewer, disabled and unready scopes; retired write cannot acknowledge success',async()=>{
  for(const options of [{role:'viewer'},{enabled:false},{ready:false}]){const f=fixture(options);assert.equal((await f.call('archiveTask','a','manual',null)).ok,false);assert.equal(f.writes.length,0);}
  const f=fixture({retireAfter:true});assert.equal((await f.call('archiveTask','a','manual',null)).ok,false);assert.equal(f.api.read().state,'error');assert.equal(f.listeners.size,0);
});
// The full canonical module is used in the repository; an exact extracted builder
// and new planner can be exercised in an isolated environment without a clone.
const duplicateSource=readFileSync(process.env.DUPLICATE_SOURCE||new URL('../workspace-duplicate-atomic-v544.js',import.meta.url),'utf8');
const browser={};vm.runInNewContext(duplicateSource,{window:browser,structuredClone,TextEncoder});
const duplicate=browser.WorkBoardDuplicateAtomicV544;
const clean=value=>JSON.parse(JSON.stringify(value));
const planArgs=()=>({scope:scopeFor('editor'),roomId:'room-a',source:'a',target:'b',expectedSourceRevision:2,expectedTargetRevision:4,now:100,tasks:{a:{id:'a',revision:2,title:'Source',description:'Source description',status:'active',tags:['source'],comments:[{id:'ca',text:'A'}],checklist:[{text:'A'}],history:[{id:'ha'}]},b:{id:'b',revision:4,title:'Target',description:'Target description',status:'active',tags:['target'],comments:[{id:'cb',text:'B'}],checklist:[{text:'B'}],history:[{id:'hb'}]},c:{id:'c',revision:1},d:{id:'d',revision:1},e:{id:'e',revision:1}},workflow:{relations:{a:{c:true},c:{a:true},b:{d:true},d:{b:true},e:{d:true}}}});
function prepare(args){assert.equal(typeof duplicate.prepareScoped,'function','Missing scoped merge planner');return clean(duplicate.prepareScoped(args));}
test('merge plan keeps both task records, revisions, archive, duplicate and reciprocal relation updates together',()=>{
  const args=planArgs(),before=JSON.stringify(args),r=prepare(args);assert.equal(r.ok,true);assert.equal(r.requiresTrustedCommit,true);
  const u=r.updates;assert.deepEqual(Object.keys(u).sort(),['tasks/a','tasks/b','workflowSharedV1/archives/a','workflowSharedV1/duplicates/a','workflowSharedV1/relations'].sort());
  assert.equal(u['tasks/a'].status,'\u5b8c\u4e86');assert.equal(u['tasks/a'].revision,3);assert.equal(u['tasks/a'].duplicateOf,'b');assert.deepEqual(u['tasks/a'].comments,[{id:'ca',text:'A'}]);assert.equal(u['tasks/b'].revision,5);assert.ok(u['tasks/b'].description.includes('Source description'));assert.deepEqual(u['tasks/b'].tags,['target','source']);assert.deepEqual(u['tasks/b'].comments,[{id:'cb',text:'B'},{id:'ca',text:'A'}]);
  assert.deepEqual(u['workflowSharedV1/archives/a'],{archivedAt:100,archivedBy:'Alice',reason:'duplicate'});assert.deepEqual(u['workflowSharedV1/duplicates/a'],{targetId:'b',mergedAt:100,mergedBy:'Alice'});
  assert.deepEqual(u['workflowSharedV1/relations'],{b:{c:true,d:true},c:{b:true},d:{b:true},e:{d:true}});assert.equal(JSON.stringify(args),before);
});
test('merge refuses stale revisions, viewer, wrong room, unknown task and invalid identity',()=>{
  for(const patch of [{expectedTargetRevision:3},{scope:scopeFor('viewer')},{roomId:'room-b'},{target:'unknown'},{source:'__proto__'}]){const r=prepare({...planArgs(),...patch});assert.equal(r.ok,false);assert.equal(r.updates,undefined);}
});
test('merge refuses source dependency use in either direction, archive or duplicate chains',()=>{
  for(const workflow of [{dependencies:{a:{c:true}}},{dependencies:{c:{a:true}}},{archives:{b:archived}},{duplicates:{c:{targetId:'a'}}},{duplicates:{a:{targetId:'b'}}}])assert.equal(prepare({...planArgs(),workflow}).ok,false);
});
test('merge refuses malformed relation maps and missing referenced tasks; handles direct source-target edge',()=>{
  for(const relations of [{a:{c:false}},{a:{unknown:true}}])assert.equal(prepare({...planArgs(),workflow:{relations}}).ok,false);
  const r=prepare({...planArgs(),workflow:{relations:{a:{b:true},b:{a:true}}}});assert.equal(r.ok,true);assert.equal(r.updates['workflowSharedV1/relations'],null);
});
test('merge never truncates existing task collections or converts unsupported map data silently',()=>{
  const a=planArgs();a.tasks.b.history=Array.from({length:80},(_,i)=>({id:'h'+i}));assert.equal(prepare(a).ok,false);
  const b=planArgs();b.tasks.a.comments={ca:{id:'ca'}};assert.equal(prepare(b).ok,false);
  const c=planArgs();c.tasks.b.comments=Array.from({length:300},(_,i)=>({id:'c'+i}));assert.equal(prepare(c).ok,false);
});
