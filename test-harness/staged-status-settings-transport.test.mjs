import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const done='\u5b8c\u4e86',scope={uid:'alice',roomId:'room-a',displayName:'Same label',role:'editor',canWriteShared:true},unavailable={status:'unavailable'};
function fixture(uid='alice'){
 const auth={currentUser:{uid,isAnonymous:false}},requests=[];
 let current=true,pending=false,verified=true,afterToken=()=>{},afterFetch=()=>{},response,code=200,fail=false;
 const transport=createFormalBoardTransport({auth,roomId:'room-a',guard:{isPending:()=>pending},sdk:{getIdTokenResult:async user=>{await afterToken();return {token:'synthetic',signInProvider:'password',claims:{sub:user.uid,email_verified:verified}};}},fetcher:async(path,opts)=>{requests.push({path,method:opts.method,credentials:opts.credentials,cache:opts.cache,headers:opts.headers,body:opts.body});await afterFetch();if(fail)throw Error('offline');return new Response(JSON.stringify(response),{status:code});}});
 return {auth,requests,reply:(value,status=200)=>{response=value;code=status;},revoke:()=>{current=false;},pending:()=>{pending=true;},unverify:()=>{verified=false;},afterToken:f=>{afterToken=f;},afterFetch:f=>{afterFetch=f;},fail:()=>{fail=true;},read:(s=scope)=>{assert.equal(typeof transport.readStatusSettings,'function','status settings transport missing');return transport.readStatusSettings(s,()=>current);}};
}
test('both roles use the fixed bodyless noncached read and receive only their list',async()=>{
 for(const s of [scope,{...scope,uid:'bob',role:'viewer',canWriteShared:false}]){
  const f=fixture(s.uid),settings={statuses:['Waiting '+s.uid,done]};
  f.reply({status:'ok',scope:s,settings});
  assert.deepEqual(await f.read(s),{status:'ok',settings});
  assert.deepEqual(f.requests,[{path:'/formal/status-settings',method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer synthetic'},body:undefined}]);
  f.reply({status:'ok',scope:s,settings:null});assert.deepEqual(await f.read(s),{status:'ok',settings:null});
 }
});
test('wrong room or account, stale guard and unverified credential dispatch no request',async()=>{
 for(const [s,setup] of [[{...scope,roomId:'room-b'},()=>{}],[{...scope,uid:'bob'},()=>{}],[{...scope,role:'owner'},()=>{}],[scope,f=>f.pending()],[scope,f=>f.unverify()],[scope,f=>f.revoke()],[scope,f=>f.afterToken(()=>f.revoke())]]){
  const f=fixture();setup(f);assert.deepEqual(await f.read(s),unavailable);assert.deepEqual(f.requests,[]);
 }
});
test('wrong scope, malformed status list and extra data are not returned',async()=>{
 const settings={statuses:['Waiting',done]};
 for(const reply of [{status:'ok',scope:{...scope,uid:'bob'},settings},{status:'ok',scope:{...scope,role:'admin'},settings},{status:'ok',scope,settings:{statuses:['Missing complete']}},{status:'ok',scope,settings:{...settings,ownerUid:'alice'}},{status:'ok',scope,settings:{statuses:[done,done]}},{status:'ok',scope,settings,legacy:'Secret'}]){
  const f=fixture();f.reply(reply);assert.deepEqual(await f.read(),unavailable);
 }
});
test('late response after account switch, logout or scope invalidation is discarded',async()=>{
 for(const setup of [f=>f.revoke(),f=>f.pending(),f=>{f.auth.currentUser={uid:'bob',isAnonymous:false};},f=>{f.auth.currentUser={uid:'alice',isAnonymous:false};}]){
  const f=fixture();f.reply({status:'ok',scope,settings:{statuses:['Waiting',done]}});f.afterFetch(()=>setup(f));assert.deepEqual(await f.read(),unavailable);assert.equal(f.requests.length,1);
 }
});
test('generic HTTP errors remain distinct from a missing list or an uncertain write',async()=>{
 const f=fixture();for(const [status,code] of [['forbidden',403],['unauthenticated',401],['unavailable',503],['invalid-request',400]]){f.reply({status},code);assert.deepEqual(await f.read(),{status});}
 f.reply({status:'forbidden',detail:'Secret'},403);assert.deepEqual(await f.read(),unavailable);
 f.reply({status:'ok',scope,settings:null},503);assert.deepEqual(await f.read(),unavailable);
 f.fail();assert.deepEqual(await f.read(),unavailable);
});
