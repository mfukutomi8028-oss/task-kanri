import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionBoardReviewGatewayV1} from '../security/production-board-review-gateway-v1.mjs';
import {projectBoardReviewResponse} from '../security/board-review-contract-v1.mjs';
import {projectTaskMentionOptionsV1} from '../security/task-comment-notifications-v1.mjs';
const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const request={authorizationHeader:'Bearer synthetic-token-1234',roomId:'room-a',intent:{}};
const room={access:{members:{alice:'editor',bob:'viewer',suspended:'editor'}},internal:{identities:{alice:{displayName:'Alice',approved:true},bob:{displayName:'Bob',approved:true},suspended:{displayName:'Suspended',approved:true,suspendedAt:1}}}};
const contract={'task-mention-options':{validate:intent=>Object.keys(intent).length===0,review:(_,s)=>projectTaskMentionOptionsV1(room,s.uid)}};
test('review returns exact allowed names, not UID, role or other private data',async()=>{
  const gateway=createProductionBoardReviewGatewayV1({inspect:async()=>({status:'bound',session:scope}),contracts:contract});
  const res=await gateway('task-mention-options',request);
  assert.equal(res.code,200);assert.deepEqual(res.body.review,{names:['Bob']});assert.deepEqual(projectBoardReviewResponse('task-mention-options',res.code,res.body,{},scope),{status:'ok',review:{names:['Bob']}});
  assert.equal(projectBoardReviewResponse('task-mention-options',200,{...res.body,review:{names:['Bob'],uids:['bob']}},{},scope),null);
  assert.equal((await gateway('task-mention-options',{...request,intent:{uid:'bob'}})).code,400);
});
test('viewer, changed authority and absent opt-in contract are denied',async()=>{
  const viewer={...scope,role:'viewer',canWriteShared:false};
  const gateway=createProductionBoardReviewGatewayV1({inspect:async()=>({status:'bound',session:viewer}),contracts:contract});
  assert.equal((await gateway('task-mention-options',request)).code,403);
  let n=0;const changed=createProductionBoardReviewGatewayV1({inspect:async()=>({status:'bound',session:++n===1?scope:viewer}),contracts:contract});
  assert.equal((await changed('task-mention-options',request)).code,403);
  assert.equal((await createProductionBoardReviewGatewayV1({inspect:async()=>({status:'bound',session:scope}),contracts:{}})('task-mention-options',request)).code,404);
});
