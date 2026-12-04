import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {planStagedTaskLifecycle as plan} from '../security/staged-task-lifecycle.mjs';
const origin='http://127.0.0.1:12345',authorizationHeader='Bearer synthetic-token-alice';
const create={kind:'create',requestId:'createA',title:'New task',description:'Body'};
const id='formalTask_'+createHash('sha256').update(JSON.stringify(['alice','createA'])).digest('hex');
const status={kind:'status',taskKey:id,expectedRevision:1,requestId:'statusA',status:'完了',completedMemo:'Done'};
const remove={kind:'delete',taskKey:id,expectedRevision:2,requestId:'deleteA'};
const unknown={status:'indeterminate',retrySameRequestId:true};
const body=intent=>({async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(intent));}});
function fixture(role='editor'){
 let state={access:{members:{alice:role}},internal:{identities:{alice:{approved:true,displayName:'Alice'}}},shared:{tasks:{legacy:{id:'legacy',title:'Legacy',revision:1}}}},reply,fail=false,after=()=>{};
 const calls=[];
 const inspect=async()=>({status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',role:state.access.members.alice,canWriteShared:state.access.members.alice!=='viewer'}});
 const writeLifecycle=async request=>{
  calls.push(request);assert.equal(request.roomId,'room-a');assert.equal(request.authorizationHeader,authorizationHeader);
  if(reply)return reply;
  const r=plan(state,request.intent,{uid:'alice',now:1796263200000});
  if(r.action==='deny')return {status:r.reason==='invalid-intent'?'invalid-request':r.reason==='not-authorized'?'forbidden':'conflict'};
  if(r.action==='commit')state=r.room;await after();if(fail)throw Error('lost ACK');
  return {status:r.action==='commit'?'applied':'already-applied',taskKey:r.taskKey,revision:r.revision,private:'not returned'};
 };
 return {calls,state:()=>state,changeRole:value=>{state.access.members.alice=value;},reply:value=>{reply=value;},fail:value=>{fail=value;},after:fn=>{after=fn;},run:(intent,patch={})=>dispatch({method:'POST',pathname:'/formal/task-lifecycle',origin,originHeader:origin,authorizationHeader,hasBody:true,contentType:'application/json',bodyStream:body(intent),...patch},{inspect,writeLifecycle})};
}
function expect(response,code,value){assert.ok(response,'lifecycle route missing');assert.equal(response.code,code);assert.deepEqual(JSON.parse(response.body),value);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);}
test('formal lifecycle endpoint creates, completes, deletes and replays without resurrecting a task',async()=>{
 const f=fixture();expect(await f.run(create),200,{status:'applied',taskKey:id,revision:1});expect(await f.run(status),200,{status:'applied',taskKey:id,revision:2});expect(await f.run(remove),200,{status:'applied',taskKey:id,revision:3});expect(await f.run(create),200,{status:'already-applied',taskKey:id,revision:1});assert.equal(Object.hasOwn(f.state().shared.tasks,id),false);assert.deepEqual(f.state().shared.tasks.legacy,{id:'legacy',title:'Legacy',revision:1});
});
test('formal lifecycle rejects a viewer and wrong origin or missing token without calling writer',async()=>{
 const viewer=fixture('viewer');expect(await viewer.run(create),403,{status:'forbidden'});assert.equal(viewer.calls.length,0);const f=fixture();expect(await f.run(create,{originHeader:'https://other.invalid'}),403,{status:'forbidden'});expect(await f.run(create,{authorizationHeader:undefined}),401,{status:'unauthenticated'});expect(await f.run(create,{hasBody:false}),400,{status:'invalid-request'});assert.equal(f.calls.length,0);
});
test('invalid lifecycle payload and stale expected revision never mutate',async()=>{
 const f=fixture();expect(await f.run({...create,uid:'bob'}),400,{status:'invalid-request'});expect(await f.run(create),200,{status:'applied',taskKey:id,revision:1});expect(await f.run({...status,expectedRevision:0}),409,{status:'conflict'});assert.equal(f.state().shared.tasks[id].revision,1);
});
test('lost ACK can retry exact command with historical receipt and changed role hides success',async()=>{
 const f=fixture();f.fail(true);expect(await f.run(create),503,unknown);assert.ok(f.state().shared.tasks[id]);f.fail(false);expect(await f.run(create),200,{status:'already-applied',taskKey:id,revision:1});f.after(()=>f.changeRole('viewer'));expect(await f.run(status),503,unknown);assert.equal(f.state().shared.tasks[id].revision,2);
});
test('unexpected lifecycle ACK key or revision cannot be reported as success',async()=>{
 const f=fixture();f.reply({status:'applied',taskKey:'wrong',revision:1});expect(await f.run(create),503,unknown);f.reply({status:'applied',taskKey:id,revision:2});expect(await f.run(create),503,unknown);f.reply({status:'applied',taskKey:'other',revision:2});expect(await f.run(status),503,unknown);
});
