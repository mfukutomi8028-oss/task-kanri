import test from 'node:test';
import assert from 'node:assert/strict';
import * as boundary from '../security/room-promotion-request-v572.mjs';
import {reviewStagedTaskDeletionV2} from '../security/staged-task-lifecycle.mjs';
import {withSyntheticRoomBackup} from './staged-room-backup-proof.mjs';

const {handleRoomTaskLifecycle:task,handleRoomScheduleWrite:schedule,handleRoomKnowledgeWrite:knowledge,handleRoomTaskDeletionV2:mixed}=boundary;
const project='demo-task-kanri-v568',roomId='room-a',now=1796263200000;
const scope={uid:'alice',roomId,role:'editor',displayName:'Alice',canWriteShared:true};
const token=uid=>'Bearer '+uid+'-synthetic-demo-token';
const values={title:'Guide',summary:'Do not return body',symptom:'Issue',action:'Fix',checkpoint:''};
const event={title:'Keep this schedule',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',location:'Room',memo:'Keep memo'};
function fixture(initial){
 let state=initial===undefined?{access:{members:{alice:'editor',admin:'admin',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},admin:{approved:true,displayName:'Admin'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{},schedules:{},knowledge:{}},personal:{bob:{todos:{keep:{title:'Private'}}}},operations:{}}:structuredClone(initial);
 let attempts=0,commits=0,checks=0,lose=false,retry=null,after=null,beforeToken=null,malformed=false;
 const service={expectedProjectId:project,now:()=>now+100,
  async verifyIdToken(t,checkRevoked){checks++;assert.equal(checkRevoked,true);if(beforeToken)await beforeToken();const uid=['alice','admin','bob'].find(u=>token(u)==='Bearer '+t);if(!uid)throw Error('Bad token');return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
  async transactRoom(id,update){assert.equal(id,roomId);attempts++;let prior=structuredClone(state),next=update(state);assert.deepEqual(state,prior);if(retry){retry(state);prior=structuredClone(state);next=update(state);assert.deepEqual(state,prior);}if(next!==undefined){state=next;commits++;}if(after)after(state);if(lose)throw Error('Lost ACK');if(malformed)return {committed:true};return {committed:next!==undefined,snapshot:{val:()=>structuredClone(state)}};}
 };
 return {service,state:()=>state,counts:()=>({attempts,commits,checks}),retry:fn=>retry=fn,after:fn=>after=fn,beforeToken:fn=>beforeToken=fn,lose:v=>lose=v,malformed:v=>malformed=v};
}
async function request(f,handler,intent,uid='alice',patch={}){
 assert.equal(typeof handler,'function','trusted transaction handler missing');
 return handler({authorizationHeader:token(uid),roomId,intent,...patch},f.service);
}
async function setup({unlinked=false}={}){
 const f=fixture();const t=await request(f,task,{kind:'create',requestId:'target',title:'Target',description:'Keep task body'});
 assert.equal(t.status,'applied');const taskKey=t.taskKey;
 const s=await request(f,schedule,{kind:'create',requestId:'scheduleA',...event,relation:{taskId:taskKey,expectedTaskRevision:1}});assert.equal(s.status,'applied');
 const create={kind:'create',requestId:'knowledgeA',taskKey,expectedTaskRevision:1,values};
 const k=await request(f,knowledge,create,'admin');assert.equal(k.status,'applied');const knowledgeId=k.knowledgeId;
 const edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1,values:{...values,action:'Updated'}};
 assert.deepEqual(await request(f,knowledge,edit),{status:'applied',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:2});
 const unlink={kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:2};
 if(unlinked)assert.deepEqual(await request(f,knowledge,unlink),{status:'applied',taskKey,taskRevision:4,knowledgeId,knowledgeRevision:3});
 const plain={kind:'delete',requestId:'deleteA',taskKey,expectedRevision:unlinked?4:3};
 const review=reviewStagedTaskDeletionV2(f.state(),plain,scope,now+100);assert.equal(review.status,'eligible');
 return {...f,taskKey,scheduleId:s.scheduleId,knowledgeId,create,edit,unlink,plain,approved:{...plain,effectsApproval:review.confirmation}};
}
test('trusted handlers commit the reviewed combined deletion once and return minimal historical acknowledgments',async()=>{
 const f=await setup(),before=structuredClone(f.state()),counts=f.counts();
 const ack={status:'applied',taskKey:f.taskKey,revision:5};assert.deepEqual(await request(f,mixed,f.approved),ack);
 assert.equal(f.counts().commits,counts.commits+1);assert.equal(f.counts().attempts,counts.attempts+1);
 assert.equal(Object.hasOwn(f.state().shared.tasks,f.taskKey),false);assert.equal(Object.hasOwn(f.state().shared.knowledge,f.knowledgeId),false);
 assert.equal(f.state().shared.schedules[f.scheduleId].relatedTaskId,'');assert.equal(f.state().shared.schedules[f.scheduleId].revision,2);
 assert.deepEqual(f.state().personal,before.personal);
 const saved=structuredClone(f.state());assert.deepEqual(await request(f,mixed,f.approved),{...ack,status:'already-applied'});
 assert.deepEqual(await request(f,knowledge,f.create,'admin'),{status:'already-applied',taskKey:f.taskKey,taskRevision:2,knowledgeId:f.knowledgeId,knowledgeRevision:1});
 assert.deepEqual(f.state(),saved);assert.equal(f.counts().commits,counts.commits+1);
});
test('transaction retry discards stale candidate after competing schedule change or revoked role',async()=>{
 for(const [mutate,status] of [[(r,f)=>r.shared.schedules[f.scheduleId].memo='Competing edit','conflict'],[r=>r.access.members.alice='viewer','forbidden'],[r=>r.internal.identities.alice.suspendedAt=0,'forbidden']]){
  const f=await setup(),counts=f.counts();f.retry(r=>mutate(r,f));assert.deepEqual(await request(f,mixed,f.approved),{status});
  assert.equal(f.counts().commits,counts.commits);assert.equal(f.state().shared.tasks[f.taskKey].revision,3);assert.equal(f.state().shared.knowledge[f.knowledgeId].revision,2);assert.equal(f.state().shared.schedules[f.scheduleId].relatedTaskId,f.taskKey);
 }
});
test('lost acknowledgement is indeterminate and exact retry does not repeat deletion',async()=>{
 const f=await setup(),counts=f.counts();f.lose(true);assert.deepEqual(await request(f,mixed,f.approved),{status:'indeterminate',retrySameRequestId:true});f.lose(false);
 const saved=structuredClone(f.state());assert.deepEqual(await request(f,mixed,f.approved),{status:'already-applied',taskKey:f.taskKey,revision:5});assert.equal(f.counts().commits,counts.commits+1);assert.deepEqual(f.state(),saved);
});
test('final snapshot corruption or malformed transaction response cannot report applied',async()=>{
 const f=await setup();f.after(r=>{if(!r.shared.tasks[f.taskKey])delete r.operations.taskKnowledgeArchives[f.taskKey];});assert.deepEqual(await request(f,mixed,f.approved),{status:'indeterminate',retrySameRequestId:true});f.after(null);
 assert.deepEqual(await request(f,mixed,f.approved),{status:'conflict'});
 const g=await setup();g.malformed(true);assert.deepEqual(await request(g,mixed,g.approved),{status:'indeterminate',retrySameRequestId:true});
});
test('wrong auth and forged or V1-shaped intents are rejected before any transaction',async()=>{
 const f=await setup(),counts=f.counts();
 for(const cmd of [f.plain,{...f.approved,uid:'admin'},{...f.approved,scheduleUnlinkApproval:f.approved.effectsApproval},{...f.approved,effectsApproval:'bad'}])assert.deepEqual(await request(f,mixed,cmd),{status:'invalid-request'});
 assert.deepEqual(await request(f,knowledge,{...f.create,author:'Forged'}),{status:'invalid-request'});
 assert.deepEqual(await request(f,mixed,f.approved,'alice',{authorizationHeader:'Bearer wrong-synthetic-token'}),{status:'unauthenticated'});
 assert.deepEqual(await request(f,mixed,f.approved,'alice',{role:'admin'}),{status:'invalid-request'});
 assert.equal(f.counts().attempts,counts.attempts);
 assert.deepEqual(await request(f,mixed,f.approved,'bob'),{status:'forbidden'});
 assert.deepEqual(await request(f,knowledge,f.create,'bob'),{status:'forbidden'});
 assert.equal(f.counts().commits,counts.commits);
});
test('command is captured before asynchronous authentication; old route cannot accept V2',async()=>{
 const f=await setup(),intent=structuredClone(f.approved);f.beforeToken(()=>{intent.effectsApproval='0'.repeat(64);});
 assert.deepEqual(await request(f,task,f.approved),{status:'invalid-request'});
 assert.deepEqual(await request(f,mixed,intent),{status:'applied',taskKey:f.taskKey,revision:5});
});
test('knowledge retry after parent deletion requires intact schedule evidence, not just archive shape',async()=>{
 const f=await setup();assert.equal((await request(f,mixed,f.approved)).status,'applied');
 const entries=f.state().operations.scheduleWrites.alice,child=Object.keys(entries).find(k=>k.startsWith('taskUnlink_'));assert.ok(child);delete entries[child];
 assert.deepEqual(await request(f,knowledge,f.create,'admin'),{status:'conflict'});
 assert.deepEqual(await request(f,mixed,f.approved),{status:'conflict'});
});
test('historical-only deletion and knowledge unlink replay retain original receipts',async()=>{
 const f=await setup({unlinked:true}),saved=structuredClone(f.state().operations.knowledgeWrites);assert.deepEqual(await request(f,mixed,f.approved),{status:'applied',taskKey:f.taskKey,revision:5});
 assert.deepEqual(f.state().operations.knowledgeWrites,saved);
 assert.deepEqual(await request(f,knowledge,f.unlink),{status:'already-applied',taskKey:f.taskKey,taskRevision:4,knowledgeId:f.knowledgeId,knowledgeRevision:3});
});
test('new handlers refuse a non-demo trusted adapter before accessing data',async()=>{
 const f=await setup();f.service.expectedProjectId='production-example';const counts=f.counts();
 for(const [handler,cmd] of [[mixed,f.approved],[knowledge,f.create]])assert.deepEqual(await request(f,handler,cmd),{status:'unavailable'});
 assert.deepEqual(f.counts(),counts);
});

function padTo(f,bytes){
 const r=f.state();r.internal.syntheticHeadroomPadding='';
 const used=Buffer.byteLength(JSON.stringify(r),'utf8');assert.ok(used<bytes);
 r.internal.syntheticHeadroomPadding='x'.repeat(bytes-used);
 assert.equal(Buffer.byteLength(JSON.stringify(r),'utf8'),bytes);
}
test('opt-in trusted room admission blocks ordinary growth near capacity but leaves existing default unchanged',async()=>{
 for(const enabled of [false,true]){
  const f=await setup();padTo(f,1677721);f.service.capacityHeadroomPreview=enabled;
  const command={kind:'create',requestId:'newTask',title:'Extra task',description:'Extra body'};
  const before=structuredClone(f.state()),counts=f.counts();const ack=await request(f,task,command);
  assert.equal(ack.status,enabled?'conflict':'applied');
  assert.equal(f.counts().commits,counts.commits+(enabled?0:1));
  if(enabled)assert.deepEqual(f.state(),before);
 }
});
test('all shared ordinary write families protect the same room headroom',async()=>{
 const f=await setup();padTo(f,1800000);f.service.capacityHeadroomPreview=true;
 const counts=f.counts(),before=structuredClone(f.state());
 const requests=[
  [task,{kind:'status',requestId:'statusPressure',taskKey:f.taskKey,expectedRevision:3,status:'対応中',completedMemo:''}],
  [boundary.handleRoomTaskEditV578,{requestId:'titlePressure',taskKey:f.taskKey,expectedRevision:3,title:'Longer task title',description:'Longer task body'}],
  [schedule,{kind:'update',requestId:'schedulePressure',scheduleId:f.scheduleId,expectedRevision:1,...event,memo:'Growing schedule memo'}],
  [knowledge,{...f.edit,requestId:'knowledgePressure',expectedTaskRevision:3,expectedKnowledgeRevision:2,values:{...values,action:'A much longer guide'}}]
 ];
 for(const [handler,command] of requests){
  const control=await setup();padTo(control,1800000);
  const allowed=await request(control,handler,command);assert.ok(['applied','updated'].includes(allowed.status),JSON.stringify(allowed));
  assert.deepEqual(await request(f,handler,command),{status:'conflict'});
 }
 assert.deepEqual(f.state(),before);assert.equal(f.counts().commits,counts.commits);
});
test('near-capacity mixed deletion and knowledge unlink remain available and exact retries are preserved',async()=>{
 for(const useMixed of [true,false]){
  const f=await setup();f.service.capacityHeadroomPreview=true;padTo(f,1800000);
  const handler=useMixed?mixed:knowledge,command=useMixed?f.approved:f.unlink,counts=f.counts();
  const reply=await request(f,handler,command);assert.equal(reply.status,'applied');
  const saved=structuredClone(f.state());assert.equal(f.counts().commits,counts.commits+1);
  assert.deepEqual(await request(f,handler,command),{...reply,status:'already-applied'});
  assert.deepEqual(f.state(),saved);assert.equal(f.counts().commits,counts.commits+1);
  assert.equal(Object.hasOwn(f.state().shared.knowledge,f.knowledgeId),false);
  assert.equal(Object.hasOwn(f.state().shared.tasks,f.taskKey),!useMixed);
 }
});
test('transaction retry rechecks headroom after a competing write without disclosing room content',async()=>{
 const f=await setup();f.service.capacityHeadroomPreview=true;const counts=f.counts();
 f.retry(()=>padTo(f,1800000));
 const command={kind:'create',requestId:'competingTask',title:'Extra task',description:'Private body'};
 assert.deepEqual(await request(f,task,command),{status:'conflict'});
 assert.equal(f.counts().commits,counts.commits);
 assert.equal(Object.keys(f.state().shared.tasks).length,1);
});
test('capacity admission cannot be selected in the client request or override authority',async()=>{
 const f=await setup();f.service.capacityHeadroomPreview=true;padTo(f,1800000);
 assert.deepEqual(await request(f,task,{kind:'create',requestId:'forged',title:'Extra',description:''},'alice',{capacityHeadroomPreview:false}),{status:'invalid-request'});
 assert.deepEqual(await request(f,mixed,f.approved,'bob'),{status:'forbidden'});
 assert.deepEqual(await request(f,knowledge,f.unlink,'bob'),{status:'forbidden'});
 assert.deepEqual(await request(f,knowledge,f.create,'admin'),{status:'already-applied',taskKey:f.taskKey,taskRevision:2,knowledgeId:f.knowledgeId,knowledgeRevision:1});
});
test('legacy ToDo promotion participates in preview headroom without changing its original ACK contract',async()=>{
 const handler=boundary.handleRoomTodoPromotionV572,command={todoId:'sourceTodo',expectedRevision:1,requestId:'promoteA',title:'Promoted task',description:'Body'};
 for(const enabled of [false,true]){
  const f=fixture();f.state().personal.alice={todos:{sourceTodo:{id:'sourceTodo',ownerUid:'alice',completed:false,revision:1,text:'Source'}}};
  f.service.makeTaskId=()=> 'promotedTask';f.service.capacityHeadroomPreview=enabled;padTo(f,1800000);
  const before=structuredClone(f.state()),result=await request(f,handler,command);
  assert.deepEqual(result,enabled?{status:'conflict'}:{status:'created',taskId:'promotedTask'});
  if(enabled)assert.deepEqual(f.state(),before);else assert.equal(f.state().personal.alice.todos.sourceTodo.completed,true);
 }
});

// A raw snapshot must preserve every receipt and the room/actor-bound IDs.
test('restore a live snapshot into the same room and preserve the reviewed mixed deletion outcome',async()=>{
 const f=await setup(),before=structuredClone(f.state());
 await withSyntheticRoomBackup(before,async readBackup=>{
  const recovered=fixture(readBackup());
  assert.deepEqual(recovered.state(),before);
  const reviewed=reviewStagedTaskDeletionV2(recovered.state(),f.plain,scope,now+100);
  assert.equal(reviewed.status,'eligible');assert.equal(reviewed.confirmation,f.approved.effectsApproval);
  assert.deepEqual(await request(recovered,mixed,f.approved),{status:'applied',taskKey:f.taskKey,revision:5});
  assert.deepEqual(await request(f,mixed,f.approved),{status:'applied',taskKey:f.taskKey,revision:5});
  assert.deepEqual(recovered.state(),f.state());assert.equal(recovered.counts().commits,1);
  assert.deepEqual(readBackup(),before);
 });
});
test('restore live-link and historical-only deletion snapshots without resurrecting records or repeating writes',async()=>{
 for(const unlinked of [false,true]){
  const f=await setup({unlinked});assert.deepEqual(await request(f,mixed,f.approved),{status:'applied',taskKey:f.taskKey,revision:5});
  const before=structuredClone(f.state());
  await withSyntheticRoomBackup(before,async readBackup=>{
   const restored=fixture(readBackup());restored.service.capacityHeadroomPreview=true;
   assert.deepEqual(await request(restored,mixed,f.approved),{status:'already-applied',taskKey:f.taskKey,revision:5});
   assert.deepEqual(await request(restored,knowledge,f.create,'admin'),{status:'already-applied',taskKey:f.taskKey,taskRevision:2,knowledgeId:f.knowledgeId,knowledgeRevision:1});
   assert.deepEqual(await request(restored,knowledge,f.edit),{status:'already-applied',taskKey:f.taskKey,taskRevision:3,knowledgeId:f.knowledgeId,knowledgeRevision:2});
   if(unlinked)assert.deepEqual(await request(restored,knowledge,f.unlink),{status:'already-applied',taskKey:f.taskKey,taskRevision:4,knowledgeId:f.knowledgeId,knowledgeRevision:3});
   assert.deepEqual(await request(restored,knowledge,{...f.create,requestId:'restoreNew',expectedTaskRevision:5},'admin'),{status:'conflict'});
   assert.equal(Object.hasOwn(restored.state().shared.tasks,f.taskKey),false);
   assert.equal(Object.hasOwn(restored.state().shared.knowledge,f.knowledgeId),false);
   assert.equal(restored.state().shared.schedules[f.scheduleId].relatedTaskId,'');
   assert.deepEqual(restored.state(),before);assert.equal(restored.counts().commits,0);
   // Authorization must still be evaluated after restore; stale operation IDs
   // do not grant access if membership is subsequently withdrawn.
   restored.state().access.members.alice='viewer';const revoked=structuredClone(restored.state());
   assert.deepEqual(await request(restored,mixed,f.approved),{status:'forbidden'});
   assert.deepEqual(restored.state(),revoked);assert.equal(restored.counts().commits,0);
  });
 }
});
test('an incomplete restored deletion proof cannot claim a successful parent or knowledge retry',async()=>{
 const f=await setup();assert.equal((await request(f,mixed,f.approved)).status,'applied');
 const source=structuredClone(f.state());const child=Object.keys(source.operations.scheduleWrites.alice).find(k=>k.startsWith('taskUnlink_'));assert.ok(child);
 for(const damage of [
  r=>delete r.operations.taskKnowledgeArchives[f.taskKey],
  r=>delete r.operations.taskLifecycleTombstones[f.taskKey],
  r=>delete r.operations.taskLifecycleWrites.alice[f.approved.requestId],
  r=>delete r.operations.scheduleWrites.alice[child],
  r=>delete r.operations.knowledgeWrites.admin[f.create.requestId],
  r=>delete r.operations.knowledgeTombstones[f.knowledgeId]
 ]){
  const copy=structuredClone(source);damage(copy);const restored=fixture(copy),before=structuredClone(copy);
  assert.deepEqual(await request(restored,mixed,f.approved),{status:'conflict'});
  assert.deepEqual(await request(restored,knowledge,f.create,'admin'),{status:'conflict'});
  assert.deepEqual(restored.state(),before);assert.equal(restored.counts().commits,0);
 }
});
