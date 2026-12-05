import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../security/staged-status-settings-contract.mjs';
import {createFormalSharedStatusReviewStore} from './staged-auth-ui-v580/formal-shared-status-review-store.mjs';
const api=await import('./staged-auth-ui-v580/formal-shared-status-commit.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('formal-shared-status-commit.mjs'))return {};throw e;});
const done='\u5b8c\u4e86',scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const intent={kind:'rename-shared',requestId:'opA',baseline:['Waiting A',done],status:'Waiting A',nextStatus:'Review A'};
const internal={status:'ready',count:2,targetStatus:'Review A',affected:[{taskKey:'a',expectedRevision:1},{taskKey:'z',expectedRevision:3}],confirmation:'a'.repeat(64)};
const unknown={status:'indeterminate',retrySameRequestId:true},ack={status:'applied',requestId:'opA',count:2};
function fixture(){
 let time=1000,authority={status:'bound',scope},answer=ack,after=null,fail=false;
 const store=createFormalSharedStatusReviewStore({now:()=>time}),review=store.issue(scope,intent,internal),body={intent:structuredClone(intent),reviewId:review.reviewId},calls=[];
 const options={store,checkAuthority:async()=>authority,write:async request=>{calls.push(structuredClone(request));after?.();if(fail)throw Error('Lost ACK');return answer;}};
 return {body,review,calls,options,expire:()=>{time=301000;},setAuthority:value=>{authority=value;},setAnswer:value=>{answer=value;},after:f=>{after=f;},lose:()=>{fail=true;},recover:()=>{fail=false;},restart:()=>{options.store=createFormalSharedStatusReviewStore({now:()=>time});}};
}
async function execute(f,body=f.body){assert.equal(typeof api.executeFormalSharedStatusCommit,'function','missing ticket-bound commit');return api.executeFormalSharedStatusCommit(body,'Bearer synthetic',f.options);}
test('only exact review-bound command reaches trusted writer and exact minimal ACK is returned',async()=>{
 const f=fixture();assert.deepEqual(await execute(f),ack);assert.deepEqual(f.calls,[{authorizationHeader:'Bearer synthetic',roomId:'room-a',intent:{...intent,confirmation:'a'.repeat(64)}}]);
 f.setAnswer({status:'already-applied',requestId:'opA',count:2});assert.deepEqual(await execute(f),{status:'already-applied',requestId:'opA',count:2});assert.deepEqual(f.calls,[f.calls[0],f.calls[0]]);
});
test('forged fields and modified review commands are not dispatched',async()=>{
 const f=fixture();for(const body of [{...f.body,force:true},{...f.body,reviewId:'invalid'},{...f.body,intent:{...intent,uid:'bob'}},{...f.body,intent:{...intent,confirmation:'a'.repeat(64)}}])assert.deepEqual(await execute(f,body),{status:'invalid-request'});
 for(const body of [{...f.body,intent:{...intent,nextStatus:'Other A'}},{...f.body,intent:{...intent,requestId:'opB'}},{...f.body,reviewId:'statusReview_'+'f'.repeat(64)}])assert.deepEqual(await execute(f,body),{status:'review-unavailable'});assert.deepEqual(f.calls,[]);
});
test('current editing scope must match ticket owner and room before dispatch',async()=>{
 const f=fixture();for(const status of ['unauthenticated','forbidden','unavailable']){f.setAuthority({status});assert.deepEqual(await execute(f),{status});}
 f.setAuthority({status:'bound',scope:{...scope,role:'viewer',canWriteShared:false}});assert.deepEqual(await execute(f),{status:'forbidden'});
 for(const patch of [{uid:'bob'},{roomId:'room-b'},{role:'admin'},{displayName:'Other'}]){f.setAuthority({status:'bound',scope:{...scope,...patch}});assert.deepEqual(await execute(f),{status:'review-unavailable'});}assert.deepEqual(f.calls,[]);
});
test('expiry or process restart never dispatches a fresh command or proves prior write failed',async()=>{
 for(const clear of [f=>f.expire(),f=>f.restart()]){const f=fixture();assert.deepEqual(await execute(f),ack);clear(f);assert.deepEqual(await execute(f),{status:'review-unavailable'});assert.equal(f.calls.length,1);}
});
test('late scope change or malformed success response cannot acknowledge an operation',async()=>{
 for(const patch of [{count:1},{requestId:'opB'},{affected:['a','z']},{status:'updated'}]){const f=fixture();f.setAnswer({...ack,...patch});assert.deepEqual(await execute(f),unknown);}
 const f=fixture();f.after(()=>f.setAuthority({status:'bound',scope:{...scope,uid:'bob'}}));assert.deepEqual(await execute(f),unknown);assert.equal(f.calls.length,1);
});
test('lost acknowledgement retains same ticket and exact command for explicit retry',async()=>{
 const f=fixture();f.lose();assert.deepEqual(await execute(f),unknown);assert.equal(f.calls.length,1);f.recover();f.setAnswer({status:'already-applied',requestId:'opA',count:2});assert.deepEqual(await execute(f),{status:'already-applied',requestId:'opA',count:2});assert.deepEqual(f.calls,[f.calls[0],f.calls[0]]);
});
test('command is snapshotted before asynchronous authority check and known denial never leaks detail',async()=>{
 const f=fixture();f.options.checkAuthority=async()=>{f.body.intent.nextStatus='Other A';return {status:'bound',scope};};f.setAnswer({status:'conflict'});assert.deepEqual(await execute(f),{status:'conflict'});assert.deepEqual(f.calls[0].intent,{...intent,confirmation:'a'.repeat(64)});
 const other=fixture();other.setAnswer({status:'conflict',secret:'private'});assert.deepEqual(await execute(other),unknown);
});
