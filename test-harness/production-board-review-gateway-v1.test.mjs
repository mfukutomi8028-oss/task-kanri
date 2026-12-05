import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionBoardReviewGatewayV1} from '../security/production-board-review-gateway-v1.mjs';
const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const auth='Bearer synthetic-token-12345';
const req={roomId:'room-a',authorizationHeader:auth,intent:{kind:'delete',taskKey:'task-a',requestId:'req-a',expectedRevision:3}};
const impact={status:'eligible',task:{id:'task-a',title:'Task A',revision:3},schedules:[],confirmation:'a'.repeat(64)};
function fixture(){
 let calls=0;const state={scope:{...scope},result:impact,valid:true,onReview:()=>{}};
 const gate=createProductionBoardReviewGatewayV1({inspect:async()=>state.scope?{status:'bound',session:state.scope}:{status:'forbidden'},contracts:{
  'task-delete-review':{validate:()=>state.valid,review:async(intent,s)=>{calls++;assert.equal(s.uid,'alice');state.onReview(intent,s);return state.result;}},
  'schedule-options':{validate:v=>v===undefined,review:async()=>({assignees:['Alice'],categories:['Work']})}
 }});
 return {gate,state,calls:()=>calls};
}
test('authenticated task deletion review returns only the bound impact',async()=>{const f=fixture();assert.deepEqual(await f.gate('task-delete-review',req),{code:200,body:{status:'ok',scope,review:impact}});assert.equal(f.calls(),1);});
test('viewer, invalid command, caller identity and unknown route are denied before review',async()=>{const f=fixture();f.state.scope={...scope,role:'viewer',canWriteShared:false};assert.equal((await f.gate('task-delete-review',req)).code,403);f.state.scope=scope;f.state.valid=false;assert.equal((await f.gate('task-delete-review',req)).code,400);assert.equal((await f.gate('task-delete-review',{...req,uid:'bob'})).code,400);assert.equal((await f.gate('unknown',req)).code,404);assert.equal(f.calls(),0);});
test('scope change during review suppresses the entire result',async()=>{const f=fixture();f.state.onReview=()=>{f.state.scope={...scope,displayName:'Other'};};assert.deepEqual(await f.gate('task-delete-review',req),{code:403,body:{status:'forbidden'}});});
test('malformed review and raw private fields are never disclosed',async()=>{const f=fixture();for(const result of [{...impact,privateData:{}},{...impact,task:{...impact.task,id:'other'}},{...impact,schedules:[{id:'s',title:'S',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',revision:1,ownerUid:'bob'}]}]){f.state.result=result;assert.deepEqual(await f.gate('task-delete-review',req),{code:503,body:{status:'unavailable'}});}});
test('known conflicts are projected without details',async()=>{const f=fixture();f.state.result={status:'conflict'};assert.deepEqual(await f.gate('task-delete-review',req),{code:409,body:{status:'conflict'}});});
test('schedule options require no client intent and preserve only reviewed choices',async()=>{const f=fixture();const input={roomId:req.roomId,authorizationHeader:auth};assert.deepEqual(await f.gate('schedule-options',input),{code:200,body:{status:'ok',scope,options:{assignees:['Alice'],categories:['Work']}}});assert.equal((await f.gate('schedule-options',{...input,intent:{}})).code,400);});
test('intent is copied before awaiting authentication',async()=>{const intent={...req.intent};let received;const gate=createProductionBoardReviewGatewayV1({inspect:async()=>{intent.taskKey='other';return {status:'bound',session:scope};},contracts:{'task-delete-review':{validate:()=>true,review:async value=>{received=value;return impact;}}}});assert.equal((await gate('task-delete-review',{...req,intent})).code,200);assert.equal(received.taskKey,'task-a');});
