import test from 'node:test';
import assert from 'node:assert/strict';
import * as editor from './staged-auth-ui-v580/formal-schedule-editor.mjs';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const id='formalTask_'+'a'.repeat(64),knowledgeId='formalKnowledge_'+'b'.repeat(64);
const row={id,title:'Saved task',description:'Private task body',revision:4,lifecycleStatus:'\u672a\u7740\u624b'};
const intent={kind:'delete',requestId:'deleteA',taskKey:id,expectedRevision:4};
const schedules=[{id:'schedule-a',title:'Keep meeting',startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',revision:2}];
const knowledge=[{id:knowledgeId,title:'Delete guide',revision:2}],confirmation='c'.repeat(64);
const mixed=(effects=knowledge)=>({status:'ok',review:{status:'eligible',task:{id,title:row.title,revision:4},schedules,knowledge:effects,confirmation}});
const legacy=()=>({status:'ok',review:{status:'eligible',task:{id,title:row.title,revision:4},schedules,confirmation}});
const impact={title:'Saved task',schedules:[{title:'Keep meeting',startLocal:'2026-12-04T23:30:12.345',endLocal:'2026-12-05T01:15:00.000'}],knowledge:[{title:'Delete guide'}]};
function fixture(){
 let current=true,allowed=true,consent=true,v1={status:'conflict'},v2=mixed(),during=()=>{},freshScope=scope,readHook=()=>{};
 const calls=[],dialogs=[],reviews=[];
 const args={scope,intent,row,isCurrent:()=>current,reviewTaskDeletion:async(s,c)=>{calls.push(['v1',c]);await readHook();return v1;},reviewTaskDeletionV2:async(s,c)=>{calls.push(['v2',c]);const reply=structuredClone(v2);if(reply.review)reviews.push(reply.review);return reply;},requestConsent:async(i,s)=>{dialogs.push({impact:i,scope:s});during();return consent;},verifiedContext:()=>({scope:freshScope,row,isCurrent:()=>current}),mixedAvailable:()=>allowed};
 return {run:patch=>editor.prepareTaskDeletion({...args,...patch}),calls,dialogs,reviews,setV1:v=>v1=v,setV2:v=>v2=v,consent:v=>consent=v,current:v=>current=v,allowed:v=>allowed=v,during:fn=>during=fn,scope:s=>freshScope=s,readHook:fn=>readHook=fn};
}
test('a definite V1 conflict prompts one mixed review with distinct effects and returns the fresh exact V2 handle',async()=>{
 const f=fixture(),result=await f.run();assert.equal(result.status,'ready');assert.deepEqual(result.intent,intent);assert.equal(result.mixedReview,f.reviews[1]);assert.notEqual(result.mixedReview,f.reviews[0]);
 assert.deepEqual(f.calls,[['v1',intent],['v2',intent],['v2',intent]]);assert.deepEqual(f.dialogs,[{impact,scope}]);
 assert.ok(Object.isFrozen(f.dialogs[0].impact.knowledge));assert.ok(!JSON.stringify(f.dialogs).includes(knowledgeId)&&!JSON.stringify(f.dialogs).includes(confirmation)&&!JSON.stringify(f.dialogs).includes(row.description));
});
test('V1 success remains V1 and other denials never fall through to V2',async()=>{
 const f=fixture();f.setV1(legacy());assert.deepEqual(await f.run(),{status:'ready',intent:{...intent,scheduleUnlinkApproval:confirmation}});assert.deepEqual(f.calls,[['v1',intent],['v1',intent]]);
 for(const reply of [{status:'forbidden'},{status:'unavailable'},{status:'unreviewed'},{status:'conflict',private:'secret'},{...legacy(),review:{...legacy().review,task:{id,title:'Other task',revision:4}}}]){const g=fixture();g.setV1(reply);assert.notEqual((await g.run()).status,'ready');assert.equal(g.calls.length,1);assert.deepEqual(g.dialogs,[]);}
 const g=fixture();g.allowed(false);assert.deepEqual(await g.run(),{status:'conflict'});assert.equal(g.calls.length,1);
});
test('cancellation and changed authority or capability never produce a mixed approval',async()=>{
 const f=fixture();f.consent(false);assert.deepEqual(await f.run(),{status:'cancelled'});assert.equal(f.calls.length,2);
 for(const change of [g=>g.allowed(false),g=>g.current(false),g=>g.scope({...scope,role:'admin'})]){const g=fixture();g.during(()=>change(g));assert.notEqual((await g.run()).status,'ready');assert.equal(g.calls.length,2);}
});
test('changed knowledge or schedule effects or digest after consent never authorize the old review',async()=>{
 for(const patch of [{knowledge:[{...knowledge[0],title:'Changed'}]},{knowledge:[]},{knowledge:[{...knowledge[0],revision:3}]},{knowledge:[{...knowledge[0],id:'formalKnowledge_'+'d'.repeat(64)}]},{schedules:[]},{schedules:[{...schedules[0],revision:3}]},{confirmation:'d'.repeat(64)}]){const f=fixture();f.during(()=>f.setV2({status:'ok',review:{...mixed().review,...patch}}));assert.deepEqual(await f.run(),{status:'conflict'});}
});
test('invalid, sparse, excessive, or protected mixed effects never reach consent',async()=>{
 for(const effects of [[...knowledge,...knowledge],Array(1),[{...knowledge[0],summary:'Private'}],[{...knowledge[0],id:'legacy'}],[{...knowledge[0],title:''}],[{...knowledge[0],revision:0}],[{...knowledge[0],revision:501}]]){const f=fixture();f.setV2(mixed(effects));assert.notEqual((await f.run()).status,'ready');assert.deepEqual(f.dialogs,[]);}
});
test('historical-only effects remain explicit and capture the original command before a fallback read',async()=>{
 const f=fixture(),mutable={...intent};f.setV2(mixed([]));f.readHook(()=>{mutable.requestId='changed';mutable.expectedRevision=9;});const result=await f.run({intent:mutable});assert.equal(result.status,'ready');assert.deepEqual(result.intent,intent);assert.deepEqual(f.dialogs[0].impact.knowledge,[]);assert.deepEqual(f.calls,[['v1',intent],['v2',intent],['v2',intent]]);
});
test('renewed review lease works with actual transport for later exact retry, not cancelled or stale view',async()=>{
 assert.equal(typeof editor.bindMixedTaskReview,'function','mixed review lifetime fence missing');
 const user={uid:'alice',isAnonymous:false},calls=[];let reading=true,retained=true,lose=true;
 const transport=createFormalBoardTransport({auth:{currentUser:user},sdk:{async getIdTokenResult(){return {signInProvider:'password',claims:{sub:'alice',email_verified:true},token:'synthetic'};}},guard:{isPending:()=>false},roomId:scope.roomId,fetcher:async(path,options)=>{
   calls.push([path,JSON.parse(options.body)]);if(path.endsWith('review-v2'))return {status:200,json:async()=>({...mixed(),scope:Object.fromEntries(['uid','roomId','role','displayName','canWriteShared'].map(key=>[key,scope[key]]))})};
   if(lose)throw Error('Lost ACK');return {status:200,json:async()=>({status:'already-applied',taskKey:id,revision:6})};
 }});
 const result=await editor.bindMixedTaskReview(transport.reviewTaskDeletionV2,()=>retained)(scope,intent,()=>reading);
 assert.equal(result.status,'ok');reading=false;
 assert.deepEqual(await transport.writeReviewedTaskDeletionV2(scope,result.review,()=>true),{status:'indeterminate',retrySameRequestId:true});lose=false;
 assert.deepEqual(await transport.writeReviewedTaskDeletionV2(scope,result.review,()=>true),{status:'already-applied',taskKey:id,revision:6});assert.deepEqual(calls[1],calls[2]);assert.deepEqual(calls[1],['/formal/task-delete-v2',{...intent,effectsApproval:confirmation}]);
 retained=false;assert.deepEqual(await transport.writeReviewedTaskDeletionV2(scope,result.review,()=>true),{status:'unavailable'});assert.equal(calls.length,3);
});
test('late read cannot acquire a retained lease after its read fence is invalidated',async()=>{
 assert.equal(typeof editor.bindMixedTaskReview,'function','mixed review lifetime fence missing');let current=true,fence;
 const reviewed=await editor.bindMixedTaskReview(async(s,i,isCurrent)=>{fence=isCurrent;current=false;return mixed();},()=>true)(scope,intent,()=>current);
 assert.deepEqual(reviewed,{status:'stale'});assert.equal(fence(),false);
});
