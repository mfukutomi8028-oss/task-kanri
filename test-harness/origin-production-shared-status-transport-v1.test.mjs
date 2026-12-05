import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionSharedStatusTransportV1} from '../origin-production-shared-status-transport-v1.mjs';

const roomId='room-a',token='synthetic.jwt-token-123456789';
const scope={status:'bound',uid:'alice',roomId,displayName:'職員A',role:'editor',canWriteShared:true};
const rename={kind:'rename-shared',requestId:'request-1',baseline:['未着手','Waiting','完了'],status:'Waiting',nextStatus:'Review'};
const confirmation='a'.repeat(64);
const user={uid:'alice',isAnonymous:false};
function fixture({fetcher,claims={},guard={isPending:()=>false},beforeToken}={}){
 const calls=[],auth={currentUser:user};
 const sdk={async getIdTokenResult(current){
  assert.equal(current,user);beforeToken?.();
  return {token,signInProvider:'password',claims:{sub:'alice',email_verified:true,...claims}};
 }};
 const transport=createProductionSharedStatusTransportV1({
  auth,sdk,guard,roomId,apiBaseUrl:'https://api.example',
  fetcher:fetcher??(async(url,options)=>{calls.push({url,options});return {status:200,async json(){return {status:'ready',count:2,targetStatus:'Review',confirmation};}};})
 });
 return {transport,auth,calls};
}
const current=()=>true;

test('review sends immutable bearer JSON and accepts only the minimal aggregate response',async()=>{
 const f=fixture(),result=await f.transport.review(scope,rename,current);
 assert.deepEqual(result,{status:'ready',count:2,targetStatus:'Review',confirmation});
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].url,'https://api.example/api/v1/shared-status/review');
 assert.equal(f.calls[0].options.method,'POST');
 assert.equal(f.calls[0].options.credentials,'omit');
 assert.equal(f.calls[0].options.cache,'no-store');
 assert.equal(f.calls[0].options.redirect,'error');
 assert.equal(f.calls[0].options.headers.authorization,'Bearer '+token);
 assert.equal(f.calls[0].options.headers['content-type'],'application/json');
 assert.deepEqual(JSON.parse(f.calls[0].options.body),{roomId,intent:rename});
});

test('transport accepts the verified session projection without an outer bound-status wrapper',async()=>{
 const f=fixture(),session={...scope};delete session.status;
 const result=await f.transport.review(session,rename,current);
 assert.equal(result.status,'ready');
 assert.equal(f.calls.length,1);
});

test('write accepts exact ACK and preserves the original request ID',async()=>{
 const f=fixture({fetcher:async(url,options)=>{fetched.push({url,options});return {status:200,async json(){return {status:'applied',requestId:rename.requestId,count:2};}};}});
 const fetched=[];
 const command={...rename,confirmation};
 const result=await f.transport.write(scope,command,current);
 assert.deepEqual(result,{status:'applied',requestId:rename.requestId,count:2});
 assert.equal(fetched[0].url,'https://api.example/api/v1/shared-status/retire');
 assert.equal(JSON.parse(fetched[0].options.body).intent.requestId,rename.requestId);
});

test('write transport never retries automatically and reports post-dispatch failures as indeterminate',async()=>{
 const f=fixture({fetcher:async()=>{throw Error('synthetic network loss');}});
 const result=await f.transport.write(scope,{...rename,confirmation},current);
 assert.deepEqual(result,{status:'indeterminate',retrySameRequestId:true});
});

test('review rejects task IDs or extra fields in the server projection',async()=>{
 const f=fixture({fetcher:async()=>({status:200,async json(){return {
  status:'ready',count:2,targetStatus:'Review',confirmation,affected:['task-a','task-b']
 };}})});
 assert.deepEqual(await f.transport.review(scope,rename,current),{status:'unavailable'});
});

test('viewer, anonymous, unverified and stale scopes cannot dispatch shared operations',async()=>{
 const f=fixture();
 assert.deepEqual(await f.transport.review({...scope,role:'viewer',canWriteShared:false},rename,current),{status:'unavailable'});
 assert.equal(f.calls.length,0);
 f.auth.currentUser={uid:'alice',isAnonymous:true};
 assert.deepEqual(await f.transport.review(scope,rename,current),{status:'unavailable'});
 f.auth.currentUser=user;
 const unverified=fixture({claims:{email_verified:false}});
 assert.deepEqual(await unverified.transport.review(scope,rename,current),{status:'unavailable'});
 const stale=fixture();
 assert.deepEqual(await stale.transport.review(scope,rename,()=>false),{status:'unavailable'});
});

test('intent is snapshotted before asynchronous credential retrieval',async()=>{
 const mutable={...rename,baseline:[...rename.baseline]};
 const f=fixture({beforeToken(){mutable.nextStatus='Changed';mutable.baseline.reverse();}});
 const result=await f.transport.review(scope,mutable,current);
 assert.equal(result.status,'ready');
 assert.equal(f.calls.length,1);
 assert.equal(JSON.parse(f.calls[0].options.body).intent.nextStatus,'Review');
 assert.deepEqual(JSON.parse(f.calls[0].options.body).intent.baseline,rename.baseline);
});

test('changed account after a dispatched write is treated as uncertain',async()=>{
 let f;
 f=fixture({fetcher:async()=>{f.auth.currentUser={uid:'bob',isAnonymous:false};return {
  status:200,async json(){return {status:'applied',requestId:rename.requestId,count:2};}
 };}});
 assert.deepEqual(await f.transport.write(scope,{...rename,confirmation},current),
  {status:'indeterminate',retrySameRequestId:true});
});

test('transport requires an HTTPS API origin and valid room identity at construction',()=>{
 const args={auth:{currentUser:user},sdk:{getIdTokenResult(){}},roomId,fetcher:async()=>({})};
 for(const apiBaseUrl of ['http://api.example','https://api.example/path','https://localhost','https://127.0.0.2','https://[::1]','https://api.local','*'])
  assert.throws(()=>createProductionSharedStatusTransportV1({...args,apiBaseUrl}),/HTTPS API origin/);
 assert.throws(()=>createProductionSharedStatusTransportV1({...args,apiBaseUrl:'https://api.example',roomId:'../room'}),/dependencies required/);
});
