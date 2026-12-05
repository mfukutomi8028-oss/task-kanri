import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
import {prepareTaskDeletion,bindMixedTaskReview} from './staged-auth-ui-v580/formal-schedule-editor.mjs';
import {handleRoomTaskLifecycle as task,handleRoomScheduleWrite as schedule,handleRoomKnowledgeWrite as knowledge,handleRoomTaskDeletionV2 as mixed} from '../security/room-promotion-request-v572.mjs';
const origin='http://127.0.0.1:54321',project='demo-task-kanri-v568',roomId='room-a',now=1796263200000;
const scope={uid:'alice',roomId,role:'editor',displayName:'Alice',canWriteShared:true};
const auth='Bearer alice-synthetic-demo-token';
const viewer='Bearer bob-synthetic-demo-token';
const values={title:'Guide',summary:'Private body not projected',symptom:'Issue',action:'Fix',checkpoint:''};
const event={title:'Retained schedule',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',location:'Room',memo:'Schedule body not projected'};
function fixture(){
 let state={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{},schedules:{},knowledge:{}},personal:{bob:{todos:{keep:{title:'Private record'}}}},operations:{}};
 let reads=0,checks=0,commits=0,transactions=0,afterRead=null,afterWrite=null,lose=false,forcedReply=null;
 const service={expectedProjectId:project,now:()=>now,async verifyIdToken(token,revoked){assert.equal(revoked,true);const uid=token===auth.slice(7)?'alice':token===viewer.slice(7)?'bob':null;if(!uid)throw Error('Invalid token');return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},async transactRoom(id,update){assert.equal(id,roomId);transactions++;const before=structuredClone(state),next=update(state);assert.deepEqual(state,before);if(next!==undefined){state=next;commits++;}if(lose)throw Error('Lost ACK');return {committed:next!==undefined,snapshot:{val:()=>structuredClone(state)}};}};
 const wrap=handler=>async request=>{assert.equal(request.roomId,roomId);const result=forcedReply??await handler(request,service);if(afterWrite)afterWrite(state);return result;};
 const deps={knowledgePreview:true,now:()=>now,inspect:async header=>{checks++;const uid=header===auth?'alice':header===viewer?'bob':null;if(!uid)return {status:'unauthenticated'};const role=state.access.members[uid],identity=state.internal.identities[uid];if(!identity?.approved||identity.suspendedAt!==undefined)return {status:'forbidden'};return {status:'bound',session:{uid,roomId,role,displayName:identity.displayName,canWriteShared:role!=='viewer'}};},readScheduleDeletionRoom:async id=>{assert.equal(id,roomId);reads++;const snapshot=structuredClone(state);if(afterRead)afterRead(state);return snapshot;},writeLifecycle:wrap(task),writeSchedule:wrap(schedule),writeKnowledge:wrap(knowledge),writeMixedDeletion:wrap(mixed)};
 const call=(path,intent,patch={},options={})=>dispatch({method:'POST',pathname:'/formal/'+path,origin,originHeader:origin,authorizationHeader:auth,hasBody:true,contentType:'application/json',bodyStream:(async function*(){yield Buffer.from(JSON.stringify(intent));})(),...patch},{...deps,...options});
 return {state:()=>state,counts:()=>({reads,checks,commits,transactions}),call,afterRead:fn=>afterRead=fn,afterWrite:fn=>afterWrite=fn,lose:v=>lose=v,reply:v=>forcedReply=v};
}
function expect(response,code,body){assert.equal(response?.code,code);assert.equal(response.headers['cache-control'],'no-store');assert.equal(Object.hasOwn(response.headers,'set-cookie'),false);const value=JSON.parse(response.body);if(body!==undefined)assert.deepEqual(value,body);return value;}
async function setup({unlink=false}={}){
 const f=fixture(),t=expect(await f.call('task-lifecycle',{kind:'create',requestId:'taskA',title:'Target',description:'Task body not projected'}),200),taskKey=t.taskKey;
 const s=expect(await f.call('schedule-write',{kind:'create',requestId:'scheduleA',...event,relation:{taskId:taskKey,expectedTaskRevision:1}}),200),scheduleId=s.scheduleId;
 const create={kind:'create',requestId:'knowledgeA',taskKey,expectedTaskRevision:1,values};
 const k=expect(await f.call('knowledge-write',create),200),knowledgeId=k.knowledgeId;
 const edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1,values:{...values,action:'Updated'}};
 expect(await f.call('knowledge-write',edit),200,{status:'applied',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:2});
 const remove={kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:2};
 if(unlink)expect(await f.call('knowledge-write',remove),200,{status:'applied',taskKey,taskRevision:4,knowledgeId,knowledgeRevision:3});
 return {...f,taskKey,scheduleId,knowledgeId,create,edit,remove,plain:{kind:'delete',requestId:'deleteA',taskKey,expectedRevision:unlink?4:3}};
}
async function approval(f){const r=expect(await f.call('task-delete-review-v2',f.plain),200);return {...f.plain,effectsApproval:r.review.confirmation};}
test('new routes are closed without explicit preview opt-in and keep the old V1 route available',async()=>{
 const f=fixture(),cmd={kind:'delete',requestId:'x',taskKey:'taskA',expectedRevision:1};
 for(const path of ['knowledge-write','task-delete-review-v2','task-delete-v2'])assert.equal(await f.call(path,cmd,{}, {knowledgePreview:false}),null);
 assert.deepEqual(f.counts(),{reads:0,checks:0,commits:0,transactions:0});
 expect(await f.call('task-lifecycle',{kind:'create',requestId:'oldTask',title:'Old path',description:''},{},{knowledgePreview:false}),200);
});
test('real new HTTP paths review minimal effects and commit a single combined update',async()=>{
 const f=await setup(),before=structuredClone(f.state()),counts=f.counts();
 const body=expect(await f.call('task-delete-review-v2',f.plain),200);
 assert.deepEqual(body.scope,scope);assert.deepEqual(body.review,{status:'eligible',task:{id:f.taskKey,title:'Target',revision:3},schedules:[{id:f.scheduleId,title:event.title,startAt:event.startAt,endAt:event.endAt,revision:1}],knowledge:[{id:f.knowledgeId,title:'Guide',revision:2}],confirmation:body.review.confirmation});
 assert.match(body.review.confirmation,/^[0-9a-f]{64}$/);assert.equal(JSON.stringify(body).includes('not projected'),false);assert.deepEqual(f.state(),before);assert.equal(f.counts().commits,counts.commits);
 const i={...f.plain,effectsApproval:body.review.confirmation};expect(await f.call('task-lifecycle',i),400,{status:'invalid-request'});
 expect(await f.call('task-delete-v2',i),200,{status:'applied',taskKey:f.taskKey,revision:5});
 assert.equal(f.counts().commits,counts.commits+1);assert.equal(Object.hasOwn(f.state().shared.tasks,f.taskKey),false);assert.equal(Object.hasOwn(f.state().shared.knowledge,f.knowledgeId),false);assert.equal(f.state().shared.schedules[f.scheduleId].relatedTaskId,'');assert.deepEqual(f.state().personal,before.personal);
 const after=structuredClone(f.state());expect(await f.call('task-delete-v2',i),200,{status:'already-applied',taskKey:f.taskKey,revision:5});expect(await f.call('knowledge-write',f.create),200,{status:'already-applied',taskKey:f.taskKey,taskRevision:2,knowledgeId:f.knowledgeId,knowledgeRevision:1});assert.deepEqual(f.state(),after);
});
test('review refuses wrong origin, missing token, viewer, forged scope and mixed write approval before reading',async()=>{
 const f=await setup(),counts=f.counts();
 expect(await f.call('task-delete-review-v2',f.plain,{originHeader:'https://other.invalid'}),403,{status:'forbidden'});
 expect(await f.call('task-delete-review-v2',f.plain,{authorizationHeader:undefined}),401,{status:'unauthenticated'});
 expect(await f.call('task-delete-review-v2',f.plain,{authorizationHeader:viewer}),403,{status:'forbidden'});
 for(const i of [{...f.plain,roomId:'room-b'},{...f.plain,effectsApproval:'0'.repeat(64)},{...f.plain,scheduleUnlinkApproval:'0'.repeat(64)}])expect(await f.call('task-delete-review-v2',i),400,{status:'invalid-request'});
 assert.equal(f.counts().reads,counts.reads);assert.equal(f.counts().transactions,counts.transactions);
});
test('scope change during review blocks disclosure and private dependencies give generic conflict',async()=>{
 const f=await setup();f.afterRead(r=>r.access.members.alice='viewer');expect(await f.call('task-delete-review-v2',f.plain),403,{status:'forbidden'});
 f.afterRead(null);f.state().access.members.alice='editor';f.state().personal.bob.todos.keep.note='Reference '+f.knowledgeId;
 expect(await f.call('task-delete-review-v2',f.plain),409,{status:'conflict'});
});
test('stale approval, unauthorized writes and malformed or oversized commands never commit',async()=>{
 const f=await setup(),i=await approval(f),counts=f.counts();
 expect(await f.call('task-delete-v2',i,{authorizationHeader:viewer}),403,{status:'forbidden'});
 expect(await f.call('knowledge-write',f.edit,{authorizationHeader:viewer}),403,{status:'forbidden'});
 expect(await f.call('knowledge-write',{...f.edit,uid:'alice'}),400,{status:'invalid-request'});
 expect(await f.call('knowledge-write',f.edit,{contentType:'text/plain'}),400,{status:'invalid-request'});
 expect(await f.call('knowledge-write',f.edit,{bodyStream:(async function*(){yield Buffer.alloc(131073,32);})()}),400,{status:'invalid-request'});
 expect(await f.call('task-delete-v2',{...i,roomId:'other'}),400,{status:'invalid-request'});
 assert.equal(f.counts().transactions,counts.transactions);
 f.state().shared.schedules[f.scheduleId].memo='Changed';expect(await f.call('task-delete-v2',i),409,{status:'conflict'});assert.equal(f.counts().commits,counts.commits);assert.equal(f.state().shared.tasks[f.taskKey].revision,3);
});
test('write loss or changed final scope produces indeterminate response without leaking protected data',async()=>{
 const f=await setup(),i=await approval(f);f.lose(true);expect(await f.call('task-delete-v2',i),503,{status:'indeterminate',retrySameRequestId:true});f.lose(false);expect(await f.call('task-delete-v2',i),200,{status:'already-applied',taskKey:f.taskKey,revision:5});
 const g=await setup(),j=await approval(g);g.afterWrite(r=>r.access.members.alice='viewer');expect(await g.call('task-delete-v2',j),503,{status:'indeterminate',retrySameRequestId:true});assert.equal(Object.hasOwn(g.state().shared.tasks,g.taskKey),false);
});
test('malformed success acknowledgements are rejected, including extra private fields',async()=>{
 const f=await setup(),i=await approval(f);
 for(const reply of [{status:'applied',taskKey:f.taskKey,revision:4,private:'secret'},{status:'applied',taskKey:'other',revision:5},{status:'applied',taskKey:f.taskKey,revision:6}]){f.reply(reply);expect(await f.call('task-delete-v2',i),503,{status:'indeterminate',retrySameRequestId:true});}
 f.reply({status:'applied',taskKey:f.taskKey,taskRevision:2,knowledgeId:f.knowledgeId,knowledgeRevision:1,private:'secret'});expect(await f.call('knowledge-write',f.create),503,{status:'indeterminate',retrySameRequestId:true});
});
test('historical-only review has no live knowledge effect and permits the single revision advance',async()=>{
 const f=await setup({unlink:true}),r=expect(await f.call('task-delete-review-v2',f.plain),200);assert.deepEqual(r.review.knowledge,[]);expect(await f.call('task-delete-v2',{...f.plain,effectsApproval:r.review.confirmation}),200,{status:'applied',taskKey:f.taskKey,revision:5});
});
test('knowledge route admits valid multi-byte content above ordinary limit without changing V1 limits',async()=>{
 const f=fixture(),t=expect(await f.call('task-lifecycle',{kind:'create',requestId:'longTask',title:'Target',description:''}),200);
 const content={...values,summary:'\u8a66'.repeat(2000),symptom:'\u8a66'.repeat(2000),action:'\u8a66'.repeat(2000),checkpoint:'\u8a66'.repeat(8192)};
 const command={kind:'create',requestId:'largeKnowledge',taskKey:t.taskKey,expectedTaskRevision:1,values:content};assert.ok(Buffer.byteLength(JSON.stringify(command))>16384);expect(await f.call('knowledge-write',command),200);
 expect(await f.call('task-lifecycle',command),400,{status:'invalid-request'});
});
test('legacy sample schedule prevents unreviewed overlap and isolated synthetic fixture permits the exact retry',async()=>{
 const f=fixture(),t=expect(await f.call('task-lifecycle',{kind:'create',requestId:'httpMixedTask',title:'Synthetic HTTP task',description:'Task body not projected'}),200);
 f.state().shared.schedules['sample-schedule']={id:'sample-schedule',title:'\u67b6\u7a7a\u306e\u4e88\u5b9a',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00',revision:1};
 const command={kind:'create',requestId:'httpMixedSchedule',title:'Synthetic HTTP retained schedule',startAt:'2027-02-02T00:00:00.000Z',endAt:'2027-02-02T01:00:00.000Z',location:'Demo',memo:'Schedule body not projected',relation:{taskId:t.taskKey,expectedTaskRevision:1}};
 const before=structuredClone(f.state());expect(await f.call('schedule-write',command),409,{status:'conflict'});assert.deepEqual(f.state(),before);
 delete f.state().shared.schedules['sample-schedule'];const saved=expect(await f.call('schedule-write',command),200);assert.equal(saved.revision,1);assert.equal(f.state().shared.schedules[saved.scheduleId].relatedTaskId,t.taskKey);
});
test('browser transport interoperates with the real dispatcher through mixed deletion and exact lost ACK retry',async()=>{
 const f=await setup(),user={uid:'alice',isAnonymous:false},isCurrent=()=>true;
 const calls=[];
 const transport=createFormalBoardTransport({auth:{currentUser:user},sdk:{async getIdTokenResult(){return {signInProvider:'password',claims:{sub:user.uid,email_verified:true},token:auth.slice(7)};}},guard:{isPending:()=>false},roomId,fetcher:async(path,options)=>{
  assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
  const command=JSON.parse(options.body);calls.push({path,command});
  const response=await f.call(path.slice('/formal/'.length),command,{authorizationHeader:options.headers.authorization});
  return {status:response.code,json:async()=>JSON.parse(response.body)};
 }});
 const updated={...f.edit,requestId:'browserEdit',expectedTaskRevision:3,expectedKnowledgeRevision:2,values:{...values,title:'Browser updated guide'}};
 assert.deepEqual(await transport.writeKnowledge(scope,updated,isCurrent),{status:'applied',taskKey:f.taskKey,taskRevision:4,knowledgeId:f.knowledgeId,knowledgeRevision:3});
 const plain={...f.plain,expectedRevision:4};const reviewed=await transport.reviewTaskDeletionV2(scope,plain,isCurrent);
 assert.equal(reviewed.status,'ok');assert.deepEqual(reviewed.review.knowledge,[{id:f.knowledgeId,title:'Browser updated guide',revision:3}]);
 f.lose(true);assert.deepEqual(await transport.writeReviewedTaskDeletionV2(scope,reviewed.review,isCurrent),{status:'indeterminate',retrySameRequestId:true});f.lose(false);
 const saved=structuredClone(f.state());assert.deepEqual(await transport.writeReviewedTaskDeletionV2(scope,reviewed.review,isCurrent),{status:'already-applied',taskKey:f.taskKey,revision:6});
 assert.deepEqual(calls.at(-1),calls.at(-2));assert.deepEqual(f.state(),saved);assert.equal(Object.hasOwn(saved.shared.tasks,f.taskKey),false);assert.equal(Object.hasOwn(saved.shared.knowledge,f.knowledgeId),false);assert.equal(saved.shared.schedules[f.scheduleId].relatedTaskId,'');
});

test('selected knowledge detail projects one proven record and current action hints without a write',async()=>{
 const f=await setup(),before=structuredClone(f.state()),counts=f.counts();
 const query={taskKey:f.taskKey,expectedTaskRevision:3};
 expect(await f.call('knowledge-detail',query),200,{status:'ok',scope,detail:{taskKey:f.taskKey,taskRevision:3,knowledge:{id:f.knowledgeId,revision:2,values:{...values,action:'Updated'}},actions:['edit','unlink']}});
 assert.deepEqual(f.state(),before);assert.equal(f.counts().transactions,counts.transactions);
 expect(await f.call('knowledge-write',f.remove),200);
 const unlinked=structuredClone(f.state());
 expect(await f.call('knowledge-detail',{...query,expectedTaskRevision:4}),200,{status:'ok',scope,detail:{taskKey:f.taskKey,taskRevision:4,knowledge:null,actions:['create']}});
 assert.deepEqual(f.state(),unlinked);
});
test('knowledge detail is opt-in and refuses bad scope or forged query before any room read',async()=>{
 const f=await setup(),query={taskKey:f.taskKey,expectedTaskRevision:3},counts=f.counts();
 assert.equal(await f.call('knowledge-detail',query,{}, {knowledgePreview:false}),null);
 expect(await f.call('knowledge-detail',query,{authorizationHeader:viewer}),403,{status:'forbidden'});
 expect(await f.call('knowledge-detail',query,{authorizationHeader:undefined}),401,{status:'unauthenticated'});
 expect(await f.call('knowledge-detail',query,{originHeader:'https://other.invalid'}),403,{status:'forbidden'});
 for(const q of [{...query,roomId:'other'},{...query,knowledgeId:f.knowledgeId},{...query,expectedTaskRevision:0},{...query,taskKey:'legacy'},{...query,expectedTaskRevision:Number.MAX_SAFE_INTEGER}])expect(await f.call('knowledge-detail',q),400,{status:'invalid-request'});
 assert.equal(f.counts().reads,counts.reads);assert.equal(f.counts().transactions,counts.transactions);
});
test('knowledge detail rejects stale revision, missing proof and residual references without revealing their contents',async()=>{
 const f=await setup(),q={taskKey:f.taskKey,expectedTaskRevision:3};
 expect(await f.call('knowledge-detail',{...q,expectedTaskRevision:2}),409,{status:'conflict'});
 for(const mutate of [r=>r.shared.knowledge[f.knowledgeId].action='Forged',r=>delete r.operations.knowledgeWrites.alice.editA,r=>r.shared.tasks[f.taskKey].knowledgeId='',r=>r.personal.bob.todos.keep.note='Private '+f.knowledgeId,r=>delete r.operations.taskLifecycleWrites.alice.taskA]){
  const g=await setup();mutate(g.state());const before=structuredClone(g.state());expect(await g.call('knowledge-detail',q),409,{status:'conflict'});assert.deepEqual(g.state(),before);
 }
 f.afterRead(r=>r.access.members.alice='viewer');expect(await f.call('knowledge-detail',q),403,{status:'forbidden'});
});
test('knowledge detail shows no creation action at the existing room knowledge limit',async()=>{
 const f=fixture(),t=expect(await f.call('task-lifecycle',{kind:'create',requestId:'capacityTask',title:'Target',description:''}),200);
 for(let i=0;i<500;i++)f.state().shared.knowledge['legacy'+i]={title:'Legacy '+i};
 const q={taskKey:t.taskKey,expectedTaskRevision:1};
 expect(await f.call('knowledge-detail',q),200,{status:'ok',scope,detail:{taskKey:t.taskKey,taskRevision:1,knowledge:null,actions:[]}});
});
test('browser selected knowledge detail interoperates with the real dispatcher and discards stale scope',async()=>{
 const f=await setup(),user={uid:'alice',isAnonymous:false};let current=true;
 const calls=[];
 const transport=createFormalBoardTransport({auth:{currentUser:user},sdk:{async getIdTokenResult(){return {signInProvider:'password',claims:{sub:user.uid,email_verified:true},token:auth.slice(7)};}},guard:{isPending:()=>false},roomId,fetcher:async(path,options)=>{
  const command=JSON.parse(options.body);calls.push({path,command});const response=await f.call(path.slice('/formal/'.length),command,{authorizationHeader:options.headers.authorization});return {status:response.code,json:async()=>JSON.parse(response.body)};
 }});
 assert.equal(typeof transport.readKnowledgeDetail,'function','selected knowledge reader missing');
 const query={taskKey:f.taskKey,expectedTaskRevision:3};const detail=await transport.readKnowledgeDetail(scope,query,()=>current);
 assert.deepEqual(detail,{status:'ok',detail:{taskKey:f.taskKey,taskRevision:3,knowledge:{id:f.knowledgeId,revision:2,values:{...values,action:'Updated'}},actions:['edit','unlink']}});
 assert.deepEqual(calls,[{path:'/formal/knowledge-detail',command:query}]);
 f.afterRead(()=>{current=false;});assert.deepEqual(await transport.readKnowledgeDetail(scope,query,()=>current),{status:'unavailable'});
});
test('mixed UI confirmation interoperates with actual V1/V2 HTTP reviews and writes, including historical-only effects',async()=>{
 for(const unlink of [false,true]){
  const f=await setup({unlink}),user={uid:'alice',isAnonymous:false},calls=[];
  const transport=createFormalBoardTransport({auth:{currentUser:user},sdk:{async getIdTokenResult(){return {signInProvider:'password',claims:{sub:user.uid,email_verified:true},token:auth.slice(7)};}},guard:{isPending:()=>false},roomId,fetcher:async(path,options)=>{
   const command=JSON.parse(options.body);calls.push({path,command});const response=await f.call(path.slice('/formal/'.length),command,{authorizationHeader:options.headers.authorization});return {status:response.code,json:async()=>JSON.parse(response.body)};
  }});
  const uiScope={status:'bound',...scope},row={...f.state().shared.tasks[f.taskKey],lifecycleStatus:'未着手'};
  let generation=0,active=true,lease=null;
  const reviewTaskDeletionV2=(s,i,current)=>{const next={};lease=next;return bindMixedTaskReview(transport.reviewTaskDeletionV2,()=>active&&lease===next)(s,i,current);};
  const before=structuredClone(f.state()),prepared=await prepareTaskDeletion({scope:uiScope,intent:f.plain,row,isCurrent:()=>generation===0,reviewTaskDeletion:transport.reviewTaskDeletion,reviewTaskDeletionV2,mixedAvailable:()=>active,
   requestConsent:async impact=>{assert.deepEqual(impact.knowledge,unlink?[]:[{title:'Guide'}]);assert.deepEqual(impact.schedules,[{title:'Retained schedule',startLocal:'2026-12-05T10:00:00.000',endLocal:'2026-12-05T11:00:00.000'}]);generation++;return true;},verifiedContext:()=>({scope:{...uiScope},row,isCurrent:()=>generation===1})});
  assert.equal(prepared.status,'ready');assert.deepEqual(prepared.intent,f.plain);assert.deepEqual(f.state(),before);assert.deepEqual(calls.map(c=>c.path),['/formal/task-delete-review','/formal/task-delete-review-v2','/formal/task-delete-review-v2']);
  generation++;f.lose(true);assert.deepEqual(await transport.writeReviewedTaskDeletionV2(uiScope,prepared.mixedReview,()=>active),{status:'indeterminate',retrySameRequestId:true});f.lose(false);
  const saved=structuredClone(f.state());assert.deepEqual(await transport.writeReviewedTaskDeletionV2(uiScope,prepared.mixedReview,()=>active),{status:'already-applied',taskKey:f.taskKey,revision:5});assert.deepEqual(calls.at(-1),calls.at(-2));assert.deepEqual(f.state(),saved);assert.equal(Object.hasOwn(saved.shared.tasks,f.taskKey),false);assert.equal(Object.hasOwn(saved.shared.knowledge,f.knowledgeId),false);assert.equal(saved.shared.schedules[f.scheduleId].relatedTaskId,'');assert.deepEqual(saved.personal,before.personal);
  active=false;assert.deepEqual(await transport.writeReviewedTaskDeletionV2(uiScope,prepared.mixedReview,()=>true),{status:'unavailable'});
 }
});
