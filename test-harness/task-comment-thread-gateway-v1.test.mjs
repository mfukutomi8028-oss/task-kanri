import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionBoardReviewGatewayV1} from '../security/production-board-review-gateway-v1.mjs';
import {validTaskCommentThreadQueryV1,projectTaskCommentThreadV1} from '../security/task-activity-v1.mjs';
import {projectBoardReviewResponse} from '../security/board-review-contract-v1.mjs';
const query={taskKey:'task-a',expectedRevision:4,offset:0};
const request={authorizationHeader:'Bearer synthetic-token-1234',roomId:'room-a',intent:query};
const row={id:'task-a',revision:4,comments:[{id:'c1',author:'Alice',authorUid:'alice',text:'Memo',type:'作業メモ',createdAt:1796428800000}]};
const viewer={uid:'bob',roomId:'room-a',displayName:'Bob',role:'viewer',canWriteShared:false};
const editor={...viewer,role:'editor',canWriteShared:true};
const bound=session=>({status:'bound',session});
test('viewer can read reviewed comment page but not mutation reviews; no UID in comments',async()=>{
  const gateway=createProductionBoardReviewGatewayV1({inspect:async()=>bound(viewer),contracts:{
    'task-comment-thread':{validate:validTaskCommentThreadQueryV1,review:(q,s)=>projectTaskCommentThreadV1(row,q,s.canWriteShared)},
    'schedule-options':{validate:()=>true,review:()=>{throw Error('must not run');}}
  }});
  const res=await gateway('task-comment-thread',request);assert.equal(res.code,200);assert.equal(res.body.detail.canAppend,false);
  assert.deepEqual(res.body.detail.comments,[{id:'c1',author:'Alice',text:'Memo',type:'作業メモ',createdAt:1796428800000,replyTo:''}]);
  assert.equal(projectBoardReviewResponse('task-comment-thread',res.code,res.body,query,viewer).status,'ok');
  assert.deepEqual(await gateway('schedule-options',{authorizationHeader:request.authorizationHeader,roomId:'room-a'}),{code:403,body:{status:'forbidden'}});
});
test('changed authority after reading discards the page, and disabled contract is absent',async()=>{
  let calls=0;
  const gateway=createProductionBoardReviewGatewayV1({inspect:async()=>bound(++calls===1?editor:viewer),contracts:{
    'task-comment-thread':{validate:validTaskCommentThreadQueryV1,review:(q,s)=>projectTaskCommentThreadV1(row,q,s.canWriteShared)}
  }});
  assert.deepEqual(await gateway('task-comment-thread',request),{code:403,body:{status:'forbidden'}});
  const disabled=createProductionBoardReviewGatewayV1({inspect:async()=>bound(editor),contracts:{}});
  assert.equal((await disabled('task-comment-thread',request)).code,404);
});
