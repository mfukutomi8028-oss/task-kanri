// Exercise the real trusted service with a deterministic transaction double.
// The actual Firebase adapter is covered separately in the demo Emulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../security/room-promotion-request-v572.mjs';
const project='demo-task-kanri-v568',roomId='room-a',now=1796428800000;
const done='\u5b8c\u4e86',old='Waiting A',target='Review A',base=[old,'Other A',done];
const auth=uid=>'Bearer synthetic-token-'+uid;
const row=(status=old,revision=1)=>({title:'Synthetic',description:'Keep body',status,revision,recurrence:'none',completedAt:0,completedMemo:'',history:[{text:'Prior history'}]});
const initial=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{statuses:[old,done]}},shared:{tasks:{a:row(),z:row(old,3),other:row('\u672a\u7740\u624b')},schedules:{s:{relatedTaskId:'a'}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[...base]}},bob:{statusSettings:{ownerUid:'bob',statuses:[old,done]}}},operations:{unrelated:{keep:true}}});
const rename=(patch={})=>({kind:'rename-shared',requestId:'renameA',baseline:[...base],status:old,nextStatus:target,...patch});
const unknown={status:'indeterminate',retrySameRequestId:true};
const applied=id=>({status:'applied',requestId:id,count:2});
const historical=id=>({status:'already-applied',requestId:id,count:2});
function fixture(){
 let state=initial(),reads=0,transactions=0,commits=0,verified=0,claim={},retry=null,corrupt=null,lost=false,phantom=false,afterToken=null;
 const service={expectedProjectId:project,now:()=>now,async verifyIdToken(token,revoked){assert.equal(revoked,true);verified++;if(afterToken)afterToken();const uid=token==='synthetic-token-alice'?'alice':token==='synthetic-token-bob'?'bob':null;return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'},...claim};},
  async readRoom(id){assert.equal(id,roomId);reads++;return structuredClone(state);},
  async transactRoom(id,apply){assert.equal(id,roomId);transactions++;if(phantom)return {committed:true,snapshot:{val:()=>structuredClone(state)}};
   let candidate=apply(structuredClone(state));
   if(retry){retry(state);retry=null;candidate=apply(structuredClone(state));}
   if(candidate===undefined)return {committed:false,snapshot:{val:()=>structuredClone(state)}};
   if(corrupt){candidate=structuredClone(candidate);corrupt(candidate);corrupt=null;}
   state=structuredClone(candidate);commits++;
   if(lost)throw Error('Synthetic post-commit ACK loss');
   return {committed:true,snapshot:{val:()=>structuredClone(state)}};
  }};
 function call(name,intent,uid='alice',adapter=service,patch={}){
  assert.equal(typeof api[name],'function','missing authenticated shared status service');
  return api[name]({authorizationHeader:auth(uid),roomId,intent,...patch},adapter);
 }
 const review=(intent=rename(),uid='alice',adapter=service,patch={})=>call('handleRoomSharedStatusReview',intent,uid,adapter,patch);
 const write=(intent,uid='alice',adapter=service,patch={})=>call('handleRoomSharedStatusRetirement',intent,uid,adapter,patch);
 return {service,review,write,state:()=>structuredClone(state),mutate:f=>f(state),counts:()=>({reads,transactions,commits,verified}),retry:f=>{retry=f;},corrupt:f=>{corrupt=f;},lose:()=>{lost=true;},phantom:()=>{phantom=true;},claim:value=>{claim=value;},afterToken:f=>{afterToken=f;}};
}
async function confirmed(f,intent=rename()){
 const review=await f.review(intent);assert.equal(review.status,'ready',JSON.stringify(review));assert.equal(review.count,2);assert.deepEqual(review.affected,[{taskKey:'a',expectedRevision:1},{taskKey:'z',expectedRevision:3}]);assert.match(review.confirmation,/^[0-9a-f]{64}$/);return {...intent,confirmation:review.confirmation};
}
test('read-only review followed by one atomic authenticated write returns minimal ACK and durable effects',async()=>{
 const f=fixture(),before=f.state(),command=await confirmed(f);assert.deepEqual(f.state(),before);assert.equal(f.counts().transactions,0);
 assert.deepEqual(await f.write(command),applied(command.requestId));const after=f.state();
 assert.deepEqual(after.personal.alice.statusSettings.statuses,[target,'Other A',done]);assert.deepEqual(after.personal.bob,before.personal.bob);
 for(const key of ['a','z']){const row=after.shared.tasks[key];assert.equal(row.status,target);assert.equal(row.revision,before.shared.tasks[key].revision+1);assert.equal(row.history.length,2);assert.deepEqual(row.history[0],before.shared.tasks[key].history[0]);}
 assert.deepEqual(after.shared.tasks.other,before.shared.tasks.other);assert.deepEqual(after.shared.schedules,before.shared.schedules);assert.deepEqual(after.internal,before.internal);assert.deepEqual(after.operations.unrelated,before.operations.unrelated);
 assert.equal(Object.keys(after.operations.taskLifecycleWrites.alice).length,2);
 assert.deepEqual(await f.write(command),historical(command.requestId));assert.deepEqual(f.state(),after);assert.equal(f.counts().commits,1);
});
test('demo-only trusted read/write rejects other projects and invalid identity before data access',async()=>{
 const f=fixture(),command=await confirmed(f);const before=f.counts();
 for(const projectId of ['production-example','demo-task-kanri-v572']){
  const adapter={...f.service,expectedProjectId:projectId};
  assert.deepEqual(await f.review(rename(),'alice',adapter),{status:'unavailable'});assert.deepEqual(await f.write(command,'alice',adapter),{status:'unavailable'});
 }
 assert.deepEqual(f.counts(),before);
 for(const claim of [{email_verified:false},{firebase:{sign_in_provider:'anonymous'}},{aud:'foreign'},{iss:'https://foreign.invalid'}]){
  f.claim(claim);assert.deepEqual(await f.review(),{status:'unauthenticated'});assert.deepEqual(await f.write(command),{status:'unauthenticated'});
 }
 assert.equal(f.counts().reads,before.reads);assert.equal(f.counts().transactions,before.transactions);
});
test('viewer and revoked approval cannot review, commit or obtain historical acknowledgement',async()=>{
 const f=fixture(),command=await confirmed(f),before=f.state();
 assert.deepEqual(await f.review(rename({baseline:[old,done]}),'bob'),{status:'forbidden'});
 assert.deepEqual(await f.write(command,'bob'),{status:'forbidden'});assert.deepEqual(f.state(),before);
 assert.deepEqual(await f.write(command),applied(command.requestId));
 f.mutate(r=>{r.internal.identities.alice.suspendedAt=now;});const revoked=f.state();
 assert.deepEqual(await f.review(),{status:'forbidden'});assert.deepEqual(await f.write(command),{status:'forbidden'});assert.deepEqual(f.state(),revoked);
});
test('invalid request shapes and forged UID, room or approval do not reach the trusted adapter',async()=>{
 const f=fixture(),command=await confirmed(f),before=f.counts();
 for(const intent of [{...rename(),uid:'bob'},{...rename(),tasks:['a']},{...rename(),nextStatus:done}])assert.deepEqual(await f.review(intent),{status:'invalid-request'});
 for(const intent of [{...command,force:true},{...command,roomId:'room-b'},{...command,confirmation:'bad'},{...command,nextStatus:done}])assert.deepEqual(await f.write(intent),{status:'invalid-request'});
 assert.deepEqual(await f.review(rename(),'alice',f.service,{roomId:'../x'}),{status:'invalid-request'});
 assert.deepEqual(await f.write(command,'alice',f.service,{uid:'bob'}),{status:'invalid-request'});assert.deepEqual(f.counts(),before);
});
test('same command is snapshotted before async token verification',async()=>{
 const f=fixture(),command=rename(),original=structuredClone(command);
 f.afterToken(()=>{command.baseline.reverse();command.nextStatus='Changed';});const result=await f.review(command);assert.equal(result.status,'ready');assert.equal(result.targetStatus,target);
 f.afterToken(null);const write={...original,confirmation:result.confirmation};f.afterToken(()=>{write.nextStatus='Other target';write.baseline.reverse();});
 assert.deepEqual(await f.write(write),applied(original.requestId));assert.equal(f.state().shared.tasks.a.status,target);
});
test('changed snapshot or authority on a second transaction attempt aborts without a partial write',async()=>{
 for(const [mutate,status] of [[r=>{r.shared.tasks.z.title='Concurrent edit';r.shared.tasks.z.revision++;},'conflict'],[r=>{r.access.members.alice='viewer';},'forbidden']]){
  const f=fixture(),command=await confirmed(f),before=f.state();f.retry(mutate);
  assert.deepEqual(await f.write(command),{status});const after=f.state();
  assert.deepEqual(after.personal,before.personal);assert.deepEqual(after.operations,before.operations);assert.equal(after.shared.tasks.a.status,old);assert.equal(after.shared.tasks.z.status,old);assert.equal(f.counts().commits,0);
 }
});
test('committed flag without exact candidate including own settings and both task histories is indeterminate',async()=>{
 for(const mutate of [r=>{r.personal.alice.statusSettings.statuses=[...base];},r=>{delete r.shared.tasks.z;},r=>{r.shared.tasks.z.history.pop();},r=>{delete r.operations.personalStatusSettingsWrites.alice.renameA;},r=>{r.personal.bob.statusSettings.statuses.reverse();},r=>{r.internal.unrelated='Corruption';}]){
  const f=fixture(),command=await confirmed(f);f.corrupt(mutate);assert.deepEqual(await f.write(command),unknown);
 }
 const f=fixture(),command=await confirmed(f);f.phantom();assert.deepEqual(await f.write(command),unknown);
});
test('lost acknowledgement of actual committed state can only replay exact historical command',async()=>{
 const f=fixture(),command=await confirmed(f);f.lose();assert.deepEqual(await f.write(command),unknown);const saved=f.state();assert.equal(saved.shared.tasks.a.status,target);
 assert.deepEqual(await f.write(command),historical(command.requestId));assert.deepEqual(await f.write({...command,nextStatus:'Other target'}),{status:'conflict'});assert.deepEqual(f.state(),saved);assert.equal(f.counts().commits,1);
});

test('production shared-status handlers reuse the trusted transaction core without enabling the demo entry points',async()=>{
 const f=fixture(),expectedProjectId='production-example',base=f.service;
 const production={
  ...base,expectedProjectId,
  async verifyIdToken(token,revoked){
   const decoded=await base.verifyIdToken(token,revoked);
   return {...decoded,aud:expectedProjectId,iss:'https://securetoken.google.com/'+expectedProjectId};
  }
 };
 const intent=rename();
 assert.deepEqual(await f.review(intent,'alice',production),{status:'unavailable'});
 const review=await api.handleProductionRoomSharedStatusReviewV1({
  authorizationHeader:auth('alice'),roomId,intent
 },production);
 assert.equal(review.status,'ready');assert.equal(review.count,2);assert.equal(review.targetStatus,target);
 const command={...intent,confirmation:review.confirmation};
 assert.deepEqual(await api.handleProductionRoomSharedStatusRetirementV1({
  authorizationHeader:auth('alice'),roomId,intent:command
 },production),applied(command.requestId));
 assert.equal(f.state().shared.tasks.a.status,target);
 assert.deepEqual(await api.handleProductionRoomSharedStatusRetirementV1({
  authorizationHeader:auth('alice'),roomId,intent:command
 },production),historical(command.requestId));
 assert.equal(f.counts().commits,1);
});

test('production shared-status handlers reject demo, malformed and incomplete trusted adapters before room access',async()=>{
 const f=fixture(),before=f.counts();
 assert.deepEqual(await api.handleProductionRoomSharedStatusReviewV1({
  authorizationHeader:auth('alice'),roomId,intent:rename()
 },f.service),{status:'unavailable'});
 assert.deepEqual(await api.handleProductionRoomSharedStatusRetirementV1({
  authorizationHeader:auth('alice'),roomId,intent:{...rename(),confirmation:'a'.repeat(64)}
 },f.service),{status:'unavailable'});
 const incomplete={...f.service,expectedProjectId:'production-example',readRoom:undefined,transactRoom:undefined};
 assert.deepEqual(await api.handleProductionRoomSharedStatusReviewV1({
  authorizationHeader:auth('alice'),roomId,intent:rename()
 },incomplete),{status:'unavailable'});
 assert.deepEqual(await api.handleProductionRoomSharedStatusRetirementV1({
  authorizationHeader:auth('alice'),roomId,intent:{...rename(),confirmation:'a'.repeat(64)}
 },incomplete),{status:'unavailable'});
 assert.deepEqual(f.counts(),before);
});
