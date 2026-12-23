import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createScopedWorkflowReader,planWorkflowDuplicateMerge,scopedWorkflowMutationTargets,validWorkflowDuplicates} from '../board-workflow-scope-v1.mjs';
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
// The one canonical record builder is injected into the scoped merge planner.
const duplicateSource=readFileSync(new URL('../workspace-duplicate-atomic-v544.js',import.meta.url),'utf8');
const browser={};vm.runInNewContext(duplicateSource,{window:browser,structuredClone,TextEncoder});
const clean=value=>JSON.parse(JSON.stringify(value));
const planArgs=()=>({scope:scopeFor('editor'),roomId:'room-a',source:'a',target:'b',expectedSourceRevision:2,expectedTargetRevision:4,now:100,tasks:{a:{id:'a',revision:2,title:'Source',description:'Source description',status:'active',tags:['source'],comments:[{id:'ca',text:'A'}],checklist:[{text:'A'}],history:[{id:'ha'}]},b:{id:'b',revision:4,title:'Target',description:'Target description',status:'active',tags:['target'],comments:[{id:'cb',text:'B'}],checklist:[{text:'B'}],history:[{id:'hb'}]},c:{id:'c',revision:1},d:{id:'d',revision:1},e:{id:'e',revision:1}},workflow:{relations:{a:{c:true},c:{a:true},b:{d:true},d:{b:true,e:true},e:{d:true}}}});
const base='rooms/room-a/',shared=base+'workflowSharedV1/';
function prepare({tasks,workflow,...args}){
  return clean(planWorkflowDuplicateMerge({...args,shared:workflow,relationVersion:workflow.relationRevision??0,sourceTask:tasks[args.source],targetTask:tasks[args.target],taskExists:id=>Object.hasOwn(tasks,id),buildMergedRecords:browser.WorkBoardDuplicateAtomicV544.buildMergedRecords}));
}
test('merge plan is one exact patch for both records, both duplicate directions, archive and moved relations',()=>{
  const args=planArgs(),before=JSON.stringify(args),r=prepare(args);assert.equal(r.ok,true,JSON.stringify(r));
  const u=r.patch,source=u[base+'tasks/a'],target=u[base+'tasks/b'];
  assert.equal(source.status,'\u5b8c\u4e86');assert.equal(source.revision,3);assert.equal(source.duplicateOf,'b');assert.deepEqual(source.comments,[{id:'ca',text:'A'}]);
  assert.equal(target.revision,5);assert.ok(target.description.includes('Source description'));assert.deepEqual(target.tags,['target','source']);assert.deepEqual(target.comments,[{id:'cb',text:'B'},{id:'ca',text:'A'}]);
  delete u[base+'tasks/a'];delete u[base+'tasks/b'];
  assert.deepEqual(u,{
    [base+'taskRefsV1/b/duplicates/a']:true,
    [shared+'duplicates/a']:{targetId:'b',mergedAt:100,mergedBy:'Alice'},[shared+'archives/a']:{archivedAt:100,archivedBy:'Alice',reason:'duplicate'},
    [shared+'relations/a/c']:null,[shared+'relations/c/a']:null,[shared+'relations/b/c']:true,[shared+'relations/c/b']:true,
    [base+'workflowRelationRevisionV1']:{revision:1,taskId:'a',peerId:'c',linked:false,empty:false},[shared+'relationRevision']:1
  });
  assert.equal(JSON.stringify(args),before);
});
test('merge refuses stale revisions, viewer, wrong room, unknown task and invalid identity',()=>{
  for(const patch of [{expectedTargetRevision:3},{expectedSourceRevision:1},{scope:scopeFor('viewer')},{roomId:'room-b'},{target:'unknown'},{target:'a'},{source:'__proto__'}]){const r=prepare({...planArgs(),...patch});assert.equal(r.ok,false);assert.equal(r.patch,undefined);}
});
test('merge refuses source dependency use, archived endpoints, chains and a pending recurring source',()=>{
  const done={...archived,reason:'duplicate'};
  for(const [error,workflow] of [['duplicate-source-dependency',{dependencies:{a:{c:true}}}],['duplicate-source-dependency',{dependencies:{c:{a:true}}}],['duplicate-archived',{archives:{b:archived}}],['duplicate-archived',{archives:{a:archived}}],
    ['duplicate-chain',{duplicates:{c:{targetId:'a'}},archives:{c:done}}],['duplicate-chain',{duplicates:{a:{targetId:'c'}},archives:{a:done}}],['duplicate-chain',{duplicates:{b:{targetId:'c'}},archives:{b:done}}]])assert.equal(prepare({...planArgs(),workflow}).error,error);
  const pending=planArgs();pending.tasks.a.recurrence='weekly';assert.equal(prepare(pending).error,'duplicate-pending-recurrence');
  // A completed occurrence, and any recurring target, keep their generation.
  pending.tasks.a.status='\u5b8c\u4e86';pending.tasks.b.recurrence='weekly';assert.equal(prepare(pending).ok,true);
  assert.equal(prepare({...planArgs(),workflow:{dependencies:{b:{c:true}}}}).ok,true);
});
test('merge refuses malformed relation maps; the only source-target pair empties the graph',()=>{
  for(const relations of [{a:{c:false}},{a:{unknown:true}},{a:{c:true}}])assert.equal(prepare({...planArgs(),workflow:{relations}}).ok,false);
  const r=prepare({...planArgs(),workflow:{relations:{a:{b:true},b:{a:true}},relationRevision:4}});assert.equal(r.ok,true);
  assert.equal(r.patch[shared+'relations/a/b'],null);assert.equal(r.patch[shared+'relationRevision'],null);assert.deepEqual(r.patch[base+'workflowRelationRevisionV1'],{revision:5,taskId:'a',peerId:'b',linked:false,empty:true});
  const none=prepare({...planArgs(),workflow:{}});assert.equal(none.ok,true);assert.equal(Object.keys(none.patch).some(path=>path.includes('elation')),false);
});
test('merge never truncates existing task collections or converts unsupported map data silently',()=>{
  const a=planArgs();a.tasks.b.history=Array.from({length:80},(_,i)=>({id:'h'+i}));assert.equal(prepare(a).error,'duplicate-over-capacity');
  const b=planArgs();b.tasks.a.comments={ca:{id:'ca'}};assert.equal(prepare(b).error,'duplicate-unsupported-record');
  const c=planArgs();c.tasks.b.comments=Array.from({length:300},(_,i)=>({id:'c'+i}));assert.equal(prepare(c).error,'duplicate-over-capacity');
});
test('duplicate inventory requires the row, task link and archive together and releases only unrelated tasks',()=>{
  const row={targetId:'b',mergedAt:1,mergedBy:'Alice'},make=()=>({tasks:{a:{id:'a',duplicateOf:'b'},b:{id:'b'},c:{id:'c'}},shared:{duplicates:{a:{...row}},archives:{a:{...archived,reason:'duplicate'}}}});
  const good=make();assert.equal(validWorkflowDuplicates(good.shared,good.tasks),true);assert.deepEqual([...scopedWorkflowMutationTargets(good.shared,true,good.tasks)].sort(),['a','b']);
  for(const change of [x=>delete x.shared.archives,x=>delete x.shared.duplicates,x=>delete x.tasks.a.duplicateOf,x=>{x.tasks.a.duplicateOf='c';},x=>{x.tasks.c.duplicateOf='b';},x=>{x.shared.archives.a.reason='manual';},x=>{x.shared.archives.c={...archived,reason:'duplicate'};},x=>{x.shared.duplicates.a.targetId='missing';},x=>{x.shared.duplicates.a.targetId='a';},x=>{x.shared.duplicates.a.extra=true;},x=>{x.shared.duplicates.b={...row,targetId:'c'};},x=>{x.shared.duplicates=[];}]){
    const x=make();change(x);assert.equal(validWorkflowDuplicates(x.shared,x.tasks),false,String(change));assert.equal(scopedWorkflowMutationTargets(x.shared,true,x.tasks),null);
  }
});
