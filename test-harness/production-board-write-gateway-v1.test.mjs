import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionBoardWriteGatewayV1,projectBoardWriteAckV1} from '../security/production-board-write-gateway-v1.mjs';
const session={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const token='Bearer synthetic-token-12345';
const edit={taskKey:'task-a',expectedRevision:1,requestId:'edit-a',title:'Updated',description:''};
const todo={kind:'update',requestId:'todo-a',todoId:'todo-a',expectedRevision:3,text:'Updated',memo:'',completed:false};
const uncertain={code:503,body:{status:'indeterminate',retrySameRequestId:true}};
function fixture(operation='task-edit',result={status:'updated',taskKey:'task-a',revision:2}){
  let calls=0;const state={session:{...session},before:()=>{},after:()=>{},result,valid:true};
  const gate=createProductionBoardWriteGatewayV1({
    inspect:async()=>state.session?{status:'bound',session:{...state.session}}:{status:'forbidden'},
    contracts:{[operation]:{validate:()=>state.valid,write:async request=>{calls++;state.before(request);state.after();return state.result;}}}
  });
  return {gate,state,calls:()=>calls,send:(intent=edit,extra={})=>gate(operation,{authorizationHeader:token,roomId:'room-a',intent,...extra})};
}
test('shared edit returns only the exact historical ACK',async()=>{
  const f=fixture();assert.deepEqual(await f.send(),{code:200,body:{status:'updated',taskKey:'task-a',revision:2}});assert.equal(f.calls(),1);
  f.state.result={status:'already-applied',taskKey:'task-a',revision:2};
  assert.deepEqual(await f.send(),{code:200,body:f.state.result});
});
test('viewer cannot invoke a shared writer but may use personal ToDo',async()=>{
  const f=fixture();f.state.session.role='viewer';f.state.session.canWriteShared=false;
  assert.deepEqual(await f.send(),{code:403,body:{status:'forbidden'}});assert.equal(f.calls(),0);
  const p=fixture('todo-write',{status:'applied',todoId:'todo-a',revision:4});p.state.session={...f.state.session};
  assert.deepEqual(await p.send(todo),{code:200,body:p.state.result});assert.equal(p.calls(),1);
});
test('invalid command, injected identity and unapproved scope fail before mutation',async()=>{
  const f=fixture();f.state.valid=false;assert.equal((await f.send()).code,400);
  f.state.valid=true;assert.equal((await f.send(edit,{uid:'bob'})).code,400);
  f.state.session=null;assert.equal((await f.send()).code,403);assert.equal(f.calls(),0);
});
test('scope changes or malformed ACK after dispatch leave outcome uncertain',async()=>{
  const f=fixture();f.state.after=()=>{f.state.session={...session,role:'viewer',canWriteShared:false};};assert.deepEqual(await f.send(),uncertain);
  for(const result of [{status:'updated',taskKey:'task-b',revision:2},{status:'updated',taskKey:'task-a',revision:3},{status:'updated',taskKey:'task-a',revision:2,privateData:{}}]){
    const g=fixture('task-edit',result);assert.deepEqual(await g.send(),uncertain);
  }
});
test('server denial is projected without leaking details and lost write acknowledgement is uncertain',async()=>{
  const f=fixture('task-edit',{status:'conflict'});assert.deepEqual(await f.send(),{code:409,body:{status:'conflict'}});
  f.state.result={status:'conflict',detail:'internal'};assert.deepEqual(await f.send(),uncertain);
  f.state.before=()=>{throw Error('commit may have succeeded');};assert.deepEqual(await f.send(),uncertain);
});
test('validated command is snapshotted before awaiting identity',async()=>{
  const intent={...edit};let saved;const gate=createProductionBoardWriteGatewayV1({inspect:async()=>{intent.title='Changed';return {status:'bound',session};},contracts:{'task-edit':{validate:()=>true,write:async request=>{saved=request.intent;return {status:'updated',taskKey:'task-a',revision:2};}}}});
  assert.equal((await gate('task-edit',{roomId:'room-a',authorizationHeader:token,intent})).code,200);assert.equal(saved.title,'Updated');
});
test('private settings and sticky ACKs bind the exact request and note identities',()=>{
  assert.deepEqual(projectBoardWriteAckV1('status-settings-write',{requestId:'settings-a'},{status:'applied',requestId:'settings-a'},session),{status:'applied',requestId:'settings-a'});
  assert.equal(projectBoardWriteAckV1('status-settings-write',{requestId:'settings-a'},{status:'applied',requestId:'different'},session),null);
  const intent={kind:'delete',requestId:'note-remove',noteId:'note-a'};
  assert.deepEqual(projectBoardWriteAckV1('sticky-write',intent,{status:'applied',noteId:'note-a'},session),{status:'applied',noteId:'note-a'});
  assert.equal(projectBoardWriteAckV1('sticky-write',intent,{status:'applied',noteId:'note-b'},session),null);
});
test('task and schedule receipts cannot be confused with another operation or stale revision',()=>{
  const task={kind:'status',requestId:'status-a',taskKey:'task-a',expectedRevision:7};
  assert.deepEqual(projectBoardWriteAckV1('task-lifecycle',task,{status:'applied',taskKey:'task-a',revision:8},session),{status:'applied',taskKey:'task-a',revision:8});
  const schedule={kind:'update',requestId:'schedule-a',scheduleId:'schedule-a',expectedRevision:2};
  assert.deepEqual(projectBoardWriteAckV1('schedule-write',schedule,{status:'already-applied',scheduleId:'schedule-a',revision:3},session),{status:'already-applied',scheduleId:'schedule-a',revision:3});
  assert.equal(projectBoardWriteAckV1('schedule-write',schedule,{status:'applied',taskKey:'task-a',revision:3},session),null);
});
