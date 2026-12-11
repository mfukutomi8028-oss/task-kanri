import test from 'node:test';
import assert from 'node:assert/strict';
import {handleProductionBoardReadV1} from '../security/production-board-read-v1.mjs';
import {createProductionSharedStatusTransportV1} from '../origin-production-shared-status-transport-v1.mjs';
const project='example-board',roomId='room-a',authorizationHeader='Bearer synthetic-token-alice-123';
const scope={uid:'alice',roomId,displayName:'Alice',role:'viewer',canWriteShared:false};
const request={roomId,authorizationHeader};
const notice={id:'n1',taskId:'t1',title:'Notice',readAt:0,ownerUid:'alice',roomId,body:'Private',inboxStateRevision:1};
const feed={inbox:[{id:'n1',taskId:'t1',title:'Notice',read:false,revision:1}],inboxArchive:[]};
function fixture(){
  const state={active:true,revoke:false,owner:'alice',reads:0};
  const service={expectedProjectId:project,now:()=>1796428800000,
    async verifyIdToken(){return {uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
    async readIdentityBinding(){return state.active?{role:'viewer',displayName:'Alice',approved:true}:null;},
    async readBoardCollection(){throw Error('No full board read permitted');},
    async readOwnInboxSnapshot(s){assert.deepEqual(s,scope);state.reads++;if(state.revoke)state.active=false;return {inbox:{n1:{...notice,ownerUid:state.owner}},todos:{secret:'Private'}};}
  };return {service,state};
}
test('explicit opt-in viewer feed performs only one scoped snapshot and no full-board read',async()=>{
  const f=fixture();assert.equal((await handleProductionBoardReadV1('inbox-feed',request,f.service)).code,404);assert.equal(f.state.reads,0);
  assert.deepEqual(await handleProductionBoardReadV1('inbox-feed',request,f.service,{taskDetailsAvailable:true}),{code:200,body:{status:'ok',scope,feed}});
  assert.equal(f.state.reads,1);
});
test('identity revocation, wrong owner, and requested alternate UID never disclose feed',async()=>{
  const opts={taskDetailsAvailable:true};
  const f=fixture();f.state.revoke=true;assert.deepEqual(await handleProductionBoardReadV1('inbox-feed',request,f.service,opts),{code:403,body:{status:'forbidden'}});
  const g=fixture();g.state.owner='bob';assert.equal((await handleProductionBoardReadV1('inbox-feed',request,g.service,opts)).code,503);
  assert.equal((await handleProductionBoardReadV1('inbox-feed',{...request,uid:'bob'},g.service,opts)).code,400);
});
test('transport checks exact scope and response before accepting feed',async()=>{
  const user={uid:'alice',isAnonymous:false},auth={currentUser:user},calls=[];
  let response={status:'ok',scope,feed};
  const transport=createProductionSharedStatusTransportV1({auth,roomId,apiBaseUrl:'https://api.example',guard:{isPending:()=>false},
    sdk:{async getIdTokenResult(){return {token:'synthetic.jwt-token-123456789',signInProvider:'password',claims:{sub:user.uid,email_verified:true}};}},
    fetcher:async(url,options)=>{calls.push({url,options});return {status:200,async json(){return response;}};}});
  const bound={status:'bound',...scope};
  assert.deepEqual(await transport.readInboxFeed(bound,()=>true),{status:'ok',feed});
  assert.equal(calls[0].url,'https://api.example/api/v1/board/inbox-feed');assert.deepEqual(JSON.parse(calls[0].options.body),{roomId});
  response={status:'ok',scope:{...scope,uid:'bob'},feed};assert.deepEqual(await transport.readInboxFeed(bound,()=>true),{status:'unavailable'});
  response={status:'ok',scope,feed:{...feed,internal:{}}};assert.deepEqual(await transport.readInboxFeed(bound,()=>true),{status:'unavailable'});
});
