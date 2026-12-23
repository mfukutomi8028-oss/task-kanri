// Actual development-candidate authority proof, isolated demo only.
// The 400000-byte local exception is not production deployability evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,setWithPriority,onValue,runTransaction} from 'firebase/database';
import {buildWorkflowDependencyOrder as certificate,planWorkflowDependencyUpdate,createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const candidate=JSON.parse(rules).rules.rooms.$roomId;
assert.equal(candidate.workflowSharedV1['.write'],false);
assert.ok(candidate.workflowSharedV1.dependencies&&candidate.workflowDependencyRevisionV1&&candidate.workflowDependencyOrderV1);
const marker='workflowDependencyRevisionV1',order='workflowDependencyOrderV1',mirror='dependencyRevision';
const deps='workflowSharedV1/dependencies';
const slotOther=s=>s==='a'?'b':'a';
assert.ok(Buffer.byteLength(rules)<=400000,'Development-only Rules budget exceeded');
const roomPath='rooms/room-a/';
const claims={email_verified:true,firebase:{sign_in_provider:'password'}};
const task=id=>({id,revision:2,title:'Synthetic '+id,recurrence:'none',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:''});
const member=(role,approved=true)=>({role,approved,displayName:'Alice'});
const fixture=()=>({
 boardAccessV1:{'room-a':{alice:member('editor'),admin:member('admin'),viewer:member('viewer'),revoked:member('editor',false)},'room-b':{other:member('editor')}},
 rooms:{'room-a':{tasks:Object.fromEntries(['a','b','c','d'].map(id=>[id,task(id)])),taskRefsV1Meta:{version:1,complete:true,initialTaskCount:4,initialScheduleCount:0,initialLinkedSchedules:0,initialLinkedTaskReferences:0}},
 'room-b':{tasks:{a:task('a'),b:task('b')}}},boardPrivateV1:{'room-a':{other:{marker:'unchanged'}}}
});

const edgePath=(from,to)=>roomPath+deps+'/'+from+'/'+to;
const rankPath=(slot,id)=>roomPath+order+'/'+slot+'/ranks/'+id;
const incomingPath=(slot,from,to)=>roomPath+order+'/'+slot+'/incoming/'+to+'/'+from;
const markerPath=roomPath+marker,mirrorPath=roomPath+'workflowSharedV1/'+mirror;
const pairs=graph=>Object.entries(graph).flatMap(([from,row])=>Object.keys(row).map(to=>[from,to]));
const graphAfter=(old,from,desired)=>{
 const result=structuredClone(old);
 if(desired.length)result[from]=Object.fromEntries(desired.map(to=>[to,true]));else delete result[from];
 return result;
};
function command(old,revision,from,desired,{forgedRanks}={}){
 if(!forgedRanks)return planWorkflowDependencyUpdate({roomId:'room-a',graph:old,revision:revision-1,id:from,ids:desired});
 const graph=graphAfter(old,from,desired),before=certificate(old),after={ranks:forgedRanks},
  previous=Object.keys(old[from]??{}),changed=[...new Set([...previous,...desired])].filter(to=>previous.includes(to)!==desired.includes(to));
 if(!changed.length)throw Error('unchanged');
 const slot=revision%2?'a':'b',prior=slotOther(slot),patch={};
 for(const [a,b] of pairs(old))patch[incomingPath(prior,a,b)]=null;
 for(const id of Object.keys(before.ranks))patch[rankPath(prior,id)]=null;
 for(const [a,b] of pairs(graph))patch[incomingPath(slot,a,b)]=true;
 for(const [id,rank] of Object.entries(after.ranks))patch[rankPath(slot,id)]=rank;
 for(const to of changed)patch[edgePath(from,to)]=desired.includes(to)?true:null;
 patch[markerPath]={revision,slot,taskId:from,peerId:changed[0],linked:desired.includes(changed[0])};
 patch[mirrorPath]=pairs(graph).length?revision:null;
 return {graph,patch};
}
function expectedRoom(seed,graph,patch){
 const expected=structuredClone(seed),room=expected.rooms['room-a'];
 const w=room.workflowSharedV1??={};
 if(pairs(graph).length){w.dependencies=graph;w[mirror]=patch[mirrorPath];room[order]={[patch[markerPath].slot]:certificate(graph)};}
 else{delete w.dependencies;delete w[mirror];delete room[order];if(!Object.keys(w).length)delete room.workflowSharedV1;}
 room[marker]=patch[markerPath];
 return expected;
}
async function withRules(fn){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=callback=>env.withSecurityRulesDisabled(ctx=>callback(ctx.database()));
  const who=(uid,extra={})=>env.authenticatedContext(uid,{...claims,...extra}).database(),alice=who('alice');
  const reset=(seed=fixture())=>admin(db=>set(ref(db),seed));
  const snapshot=async()=>{let value;await admin(async db=>{value=(await get(ref(db))).val();});return value;};
  const write=(db,patch)=>update(ref(db),patch);
  const deny=async(db,patch,label)=>{
   const before=await snapshot();
   try{await assertFails(write(db,patch));}catch(error){throw Error('Expected rejection: '+label,{cause:error});}
   assert.deepEqual(await snapshot(),before,'Rejected update changed root: '+label);
  };
  await fn({alice,who,reset,snapshot,write,deny});
 }finally{await env.cleanup();}
}
test('dependency order authority preserves every old edge during arbitrary valid reorder and rejects forged certificates',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 const seed=fixture();await reset(seed);
 const first=command({},1,'a',['b']);
 for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}})])await deny(actor,first.patch,'unauthorized actor');
 await deny(alice,{[edgePath('a','b')]:true},'direct edge');
 await deny(alice,{[markerPath]:first.patch[markerPath]},'standalone witness');
 await deny(alice,{...first.patch,[rankPath('a','b')]:0},'equal rank');
 await deny(alice,{...first.patch,[rankPath('a','a')]:2,[rankPath('a','b')]:1},'reversed rank');
 await deny(alice,{...first.patch,[incomingPath('a','a','b')]:null},'missing reverse');
 await deny(alice,{...first.patch,[incomingPath('a','b','a')]:true},'extra reverse');
 await deny(alice,{...first.patch,[rankPath('a','c')]:2},'extra rank');
 await deny(alice,{...first.patch,[mirrorPath]:2},'wrong mirror');
 await deny(alice,{...first.patch,[edgePath('c','d')]:true,[rankPath('a','c')]:2,[rankPath('a','d')]:3,[incomingPath('a','c','d')]:true},'second source');
 await assertSucceeds(write(alice,first.patch));assert.deepEqual(await snapshot(),expectedRoom(seed,first.graph,first.patch));
 const second=command(first.graph,2,'c',['d']);await assertSucceeds(write(alice,second.patch));
 const third=command(second.graph,3,'d',['a']);
 assert.notEqual(certificate(second.graph).ranks.a,certificate(third.graph).ranks.a,'fixture must require reorder');
 const missing={...third.patch};delete missing[incomingPath('a','a','b')];
 await deny(alice,missing,'omitted unchanged reverse edge');
 const lingering={...third.patch};delete lingering[incomingPath('b','a','b')];
 await deny(alice,lingering,'old edge not retired');
 await deny(alice,{...third.patch,[edgePath('a','b')]:null},'unrelated canonical edge removal');
 await deny(alice,{[rankPath('b','a')]:999},'rank change without new epoch');
 await deny(alice,{[roomPath+order+'/b']:null},'parent removal');
 await assertSucceeds(write(alice,third.patch));assert.deepEqual(await snapshot(),expectedRoom(seed,third.graph,third.patch));
 assert.throws(()=>command(third.graph,4,'b',['c']),/dependency-cycle/);
 const cycle=command(third.graph,4,'b',['c'],{forgedRanks:{a:0,b:1,c:2,d:3}});
 await deny(alice,cycle.patch,'cycle with fabricated ranking');
 await deny(alice,third.patch,'stale replay');
 await assertFails(setWithPriority(ref(alice,rankPath('a','a')),certificate(third.graph).ranks.a,5));
 assert.deepEqual(await snapshot(),expectedRoom(seed,third.graph,third.patch));
}));
test('dependency order authority rejects competing cycle edits and keeps actual deletion fence',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 const seed=fixture();await reset(seed);
 const first=command({},1,'a',['b']),second=command({},1,'b',['a']);
 const outcomes=await Promise.allSettled([write(alice,first.patch),write(who('admin'),second.patch)]);
 assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);
 const winner=outcomes[0].status==='fulfilled'?first:second,loser=winner===first?second:first;
 assert.deepEqual(await snapshot(),expectedRoom(seed,winner.graph,winner.patch));
 await deny(alice,loser.patch,'competing stale write');
 const source=winner.patch[markerPath].taskId,target=winner.patch[markerPath].peerId;
 const cycle=command(winner.graph,2,target,[source],{forgedRanks:{[source]:0,[target]:1}});
 await deny(alice,cycle.patch,'fresh opposite edge has no valid rank');
 const deletion={
  [roomPath+'tasks/'+target]:null,
  [roomPath+'taskDeletionV1/'+target]:{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0}
 };
 await deny(alice,deletion,'linked task deletion');
 const remove=command(winner.graph,2,source,[]);
 await deny(alice,{...remove.patch,...deletion},'combined unlink and deletion');
 await assertSucceeds(write(alice,remove.patch));
 const empty=expectedRoom(seed,{},remove.patch);assert.deepEqual(await snapshot(),empty);
 await assertSucceeds(write(alice,deletion));delete empty.rooms['room-a'].tasks[target];empty.rooms['room-a'].taskDeletionV1={[target]:deletion[roomPath+'taskDeletionV1/'+target]};
 assert.deepEqual(await snapshot(),empty);
 const invalid=command({},3,source,[target]);await deny(alice,invalid.patch,'deleted endpoint');
}));
test('dependency order authority requires a certified migrated baseline and allows a staged initial graph',async()=>withRules(async({alice,reset,snapshot,write,deny})=>{
 const originalGraph={a:{b:true},c:{d:true}},seed=fixture();
 seed.rooms['room-a'].workflowSharedV1={dependencies:originalGraph};
 await reset(seed);
 const change=command(originalGraph,1,'d',['a']);
 await deny(alice,change.patch,'legacy graph without certified baseline');
 // Trusted OFFLINE staging is an assumption of this proof; no live migration.
 const staged=structuredClone(seed);
 staged.rooms['room-a'][marker]={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
 staged.rooms['room-a'][order]={b:certificate(originalGraph)};
 staged.rooms['room-a'].workflowSharedV1[mirror]=0;
 await reset(staged);
 await assertSucceeds(write(alice,change.patch));assert.deepEqual(await snapshot(),expectedRoom(staged,change.graph,change.patch));
}));

const waitUntil=async predicate=>{
 for(let i=0;i<250;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,20));}
 throw Error('Expected dependency subscription revision was not observed');
};
test('adopted dependency writer uses initial certified graph, acknowledged update and coherent revision',async()=>withRules(async({alice,who,reset,snapshot,write})=>{
 const seed=fixture(),graph={a:{b:true},c:{d:true}};
 const room=seed.rooms['room-a'];
 room.workflowSharedV1={dependencies:graph,dependencyRevision:0,relations:{b:{d:true},d:{b:true}},relationRevision:1};
 room.workflowRelationRevisionV1={revision:1,taskId:'b',peerId:'d',linked:true,empty:false};
 room.workflowRelationGuardV1=true;
 room[marker]={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
 room[order]={b:certificate(graph)};
 await reset(seed);
 const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
 let enabled=false,active=true,frozen=false,reads=0,writes=0,patches=[];
 const sdk={ref,onValue:(target,next,error)=>onValue(target,snapshot=>{if(!frozen)next(snapshot);},error),runTransaction,
  get:async target=>{reads++;return get(target);},
  update:async(target,patch)=>{writes++;patches.push(structuredClone(patch));return update(target,patch);}};
 const reader=createScopedWorkflowReader({scope,readScope:()=>active?scope:null,db:alice,sdk,onChange:()=>{},canWriteDependencies:()=>enabled,readTaskIds:()=>new Set(['a','b','c','d'])});
 reader.start();
 try{
  await waitUntil(()=>reader.read().state==='ready');
  assert.deepEqual(await reader.writeDependencies('d',['a'],[]),{ok:false,error:'write-not-available'});
  assert.deepEqual({reads,writes},{reads:0,writes:0});enabled=true;
  const first=command(graph,1,'d',['a']);
  assert.deepEqual(await reader.writeDependencies('d',['a'],[]),{ok:true});
  await waitUntil(()=>reader.read().shared.dependencyRevision===1);
  assert.deepEqual({reads,writes},{reads:0,writes:1});
  assert.deepEqual(patches[0],first.patch);
  let expected=expectedRoom(seed,first.graph,first.patch);assert.deepEqual(await snapshot(),expected);
  assert.deepEqual(await reader.writeDependencies('d',['a'],[]),{ok:false,error:'revision-or-relation-mismatch',conflict:true});
  assert.deepEqual(await reader.writeDependencies('b',['c'],[]),{ok:false,error:'dependency-cycle'});
  assert.deepEqual(await reader.writeDependencies('d',['a'],['a']),{ok:true,noChange:true});
  assert.deepEqual({reads,writes},{reads:0,writes:1});
  // A second valid writer changes an unrelated row while the listener is frozen.
  frozen=true;const second=command(first.graph,2,'c',[]);
  await assertSucceeds(write(who('admin'),second.patch));
  expected=expectedRoom(seed,second.graph,second.patch);
  assert.deepEqual(await reader.writeDependencies('a',[],['b']),{ok:false,error:'revision-or-relation-mismatch',conflict:true});
  assert.deepEqual({reads,writes},{reads:1,writes:2});
  assert.deepEqual(await snapshot(),expected);
  active=false;assert.equal((await reader.writeDependencies('a',[],['b'])).ok,false);
  assert.equal(reader.read().state,'error');
 }finally{reader.dispose();}
}));
test('adopted dependency writer retains history after empty graph and uses one marker read on new explicit edit',async()=>withRules(async({alice,reset,snapshot})=>{
 const seed=fixture();await reset(seed);
 const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
 let reads=0,writes=0,active=true;
 const sdk={ref,onValue,runTransaction,get:async target=>{reads++;return get(target);},update:async(target,patch)=>{writes++;return update(target,patch);}};
 const reader=createScopedWorkflowReader({scope,readScope:()=>active?scope:null,db:alice,sdk,onChange:()=>{},canWriteDependencies:()=>true,readTaskIds:()=>new Set(['a','b','c','d'])});
 reader.start();
 try{
  await waitUntil(()=>reader.read().state==='ready');
  const first=command({},1,'a',['b']);
  assert.deepEqual(await reader.writeDependencies('a',['b'],[]),{ok:true});
  await waitUntil(()=>reader.read().shared.dependencyRevision===1);
  assert.deepEqual({reads,writes},{reads:1,writes:1});
  assert.deepEqual(await snapshot(),expectedRoom(seed,first.graph,first.patch));
  const second=command(first.graph,2,'a',[]);
  assert.deepEqual(await reader.writeDependencies('a',[],['b']),{ok:true});
  await waitUntil(()=>reader.read().shared.dependencyRevision===undefined);
  assert.deepEqual({reads,writes},{reads:1,writes:2});
  assert.deepEqual(await snapshot(),expectedRoom(seed,{},second.patch));
  const third=command({},3,'b',['c']);
  assert.deepEqual(await reader.writeDependencies('b',['c'],[]),{ok:true});
  await waitUntil(()=>reader.read().shared.dependencyRevision===3);
  assert.deepEqual({reads,writes},{reads:2,writes:3});
  assert.deepEqual(await snapshot(),expectedRoom(seed,third.graph,third.patch));
 }finally{active=false;reader.dispose();}
}));
