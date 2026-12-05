import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345',path='/formal/status-settings',done='\u5b8c\u4e86';
const scope=(uid='alice',role=uid==='alice'?'editor':'viewer')=>({uid,roomId:'room-a',displayName:'Same label',role,canWriteShared:role!=='viewer'});
const fixture=()=>{
 let authority={status:'bound',session:scope()},raw={ownerUid:'alice',statuses:['Waiting A',done]},afterRead=()=>{};
 const reads=[],checks=[];
 return {reads,checks,bind:value=>{authority=value;},value:value=>{raw=value;},afterRead:f=>{afterRead=f;},run:async(patch={})=>{
  const response=await dispatchFormalPreviewRequest({method:'POST',pathname:path,origin,originHeader:origin,authorizationHeader:'Bearer synthetic',...patch},{
   inspect:async token=>{checks.push(token);return structuredClone(authority);},
   readCollection:async key=>{reads.push(key);await afterRead();return structuredClone(raw);}
  });
  assert.ok(response,'status settings route missing');
  assert.equal(response.headers['cache-control'],'no-store');
  assert.equal(response.headers['set-cookie'],undefined);
  return {code:response.code,body:JSON.parse(response.body)};
 }};
};
test('both editor and viewer may read only their exact UID status-settings leaf',async()=>{
 for(const uid of ['alice','bob']){
  const f=fixture(),s=scope(uid),statuses=['Waiting '+uid,done];
  f.bind({status:'bound',session:s});f.value({ownerUid:uid,statuses});
  assert.deepEqual(await f.run(),{code:200,body:{status:'ok',scope:s,settings:{statuses}}});
  assert.deepEqual(f.reads,['roomsV2/room-a/personal/'+uid+'/statusSettings']);
  assert.deepEqual(f.checks,['Bearer synthetic','Bearer synthetic']);
 }
});
test('absent settings return null without reading legacy or peer settings',async()=>{
 const f=fixture();f.value(null);assert.deepEqual(await f.run(),{code:200,body:{status:'ok',scope:scope(),settings:null}});
 assert.deepEqual(f.reads,['roomsV2/room-a/personal/alice/statusSettings']);
});
test('request body, cross-origin and missing token deny before any authority or data read',async()=>{
 for(const [patch,code,status] of [[{hasBody:true},400,'invalid-request'],[{originHeader:'https://other.test'},403,'forbidden'],[{authorizationHeader:undefined},401,'unauthenticated']]){
  const f=fixture();assert.deepEqual(await f.run(patch),{code,body:{status}});assert.deepEqual(f.reads,[]);assert.deepEqual(f.checks,[]);
 }
});
test('unbound, unsafe or unapproved scope never reads private settings',async()=>{
 for(const [authority,code,status] of [[{status:'unauthenticated'},401,'unauthenticated'],[{status:'unavailable'},503,'unavailable'],[{status:'forbidden'},403,'forbidden'],[{status:'bound',session:{...scope(),uid:'../bob'}},403,'forbidden'],[{status:'bound',session:{...scope(),roomId:'../room'}},403,'forbidden'],[{status:'bound',session:{...scope(),role:'owner'}},403,'forbidden']]){
  const f=fixture();f.bind(authority);assert.deepEqual(await f.run(),{code,body:{status}});assert.deepEqual(f.reads,[]);
 }
});
test('malformed and foreign-owner records return only generic unavailable',async()=>{
 for(const raw of [{ownerUid:'bob',statuses:['Secret B',done]},{ownerUid:'alice',statuses:['Missing complete']},{ownerUid:'alice',statuses:['Private',done],legacy:'Secret'},{statuses:[done]},undefined,[]]){
  const f=fixture();f.value(raw);assert.deepEqual(await f.run(),{code:503,body:{status:'unavailable'}});
 }
});
test('late revoked, changed account, room or role discards the previously read settings',async()=>{
 for(const authority of [{status:'forbidden'},{status:'bound',session:scope('bob')},{status:'bound',session:{...scope(),roomId:'room-b'}},{status:'bound',session:scope('alice','viewer')},{status:'bound',session:{...scope(),displayName:'New label'}}]){
  const f=fixture();f.afterRead(()=>f.bind(authority));assert.deepEqual(await f.run(),{code:403,body:{status:'forbidden'}});assert.equal(f.reads.length,1);assert.equal(f.checks.length,2);
 }
 const f=fixture();f.afterRead(()=>{throw Error('private backend error');});assert.deepEqual(await f.run(),{code:503,body:{status:'unavailable'}});
});
