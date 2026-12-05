import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createProductionSharedStatusTransportV1} from '../origin-production-shared-status-transport-v1.mjs';

const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const viewer={...scope,role:'viewer',canWriteShared:false};
const current=()=>true;
const edit={taskKey:'task-a',expectedRevision:1,requestId:'edit-a',title:'Updated',description:''};
const todo={kind:'update',requestId:'todo-a',todoId:'todo-a',expectedRevision:3,text:'Updated',memo:'',completed:false};
const uncertain={status:'indeterminate',retrySameRequestId:true};
const unavailable={status:'unavailable'};
const hash=value=>createHash('sha256').update(value).digest('hex');
function fixture(){
  const user={uid:'alice',isAnonymous:false},auth={currentUser:user},calls=[];
  const state={pending:false,verified:true,onToken:()=>{},onResponse:()=>{},code:200,body:{status:'updated',taskKey:'task-a',revision:2}};
  const transport=createProductionSharedStatusTransportV1({auth,roomId:'room-a',apiBaseUrl:'https://api.example',guard:{isPending:()=>state.pending},
    sdk:{async getIdTokenResult(){state.onToken();return {token:'synthetic-token-12345',signInProvider:'password',claims:{sub:user.uid,email_verified:state.verified}};}},
    fetcher:async(url,options)=>{calls.push({url,options});state.onResponse();return {status:state.code,async json(){return state.body;}};}});
  return {transport,auth,calls,state};
}
test('task edit dispatches fixed route and room with exact historical acknowledgement',async()=>{
  const f=fixture();assert.equal(typeof f.transport.writeBoard,'function');
  assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),f.state.body);
  const {url,options}=f.calls[0];assert.equal(url,'https://api.example/api/v1/board/task-edit');
  assert.deepEqual(JSON.parse(options.body),{roomId:'room-a',intent:edit});assert.equal(options.credentials,'omit');
  f.state.body={status:'already-applied',taskKey:'task-a',revision:2};
  assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),f.state.body);
});
test('viewer cannot send shared mutation but can update own todo and status settings',async()=>{
  const f=fixture();assert.deepEqual(await f.transport.writeBoard(viewer,'task-edit',edit,current),unavailable);assert.equal(f.calls.length,0);
  f.state.body={status:'applied',todoId:'todo-a',revision:4};
  assert.deepEqual(await f.transport.writeBoard(viewer,'todo-write',todo,current),f.state.body);
  const intent={kind:'add',requestId:'settings-a',baseline:['Waiting','\u5b8c\u4e86'],status:'Review'};
  f.state.body={status:'applied',requestId:'settings-a'};
  assert.deepEqual(await f.transport.writeStatusSettings(viewer,intent,current),f.state.body);
  assert.equal(f.calls[1].url,'https://api.example/api/v1/board/status-settings-write');
});
test('unknown route, injected owner, invalid revision and missing generation predicate never dispatch',async()=>{
  const f=fixture();
  for(const [route,intent,cb] of [['../board/read',edit,current],['task-edit',{...edit,uid:'bob'},current],['task-edit',{...edit,expectedRevision:-1},current],['task-edit',edit,undefined]])
    assert.deepEqual(await f.transport.writeBoard(scope,route,intent,cb),unavailable);
  assert.equal(f.calls.length,0);
});
test('incorrect record, revision, extra fields or unexpected status are indeterminate',async()=>{
  const f=fixture();for(const body of [{status:'updated',taskKey:'task-b',revision:2},{status:'updated',taskKey:'task-a',revision:3},{status:'updated',taskKey:'task-a',revision:2,internal:{}},{status:'applied',taskKey:'task-a',revision:2}]){
    f.state.body=body;assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),uncertain);
  }
});
test('deterministic create IDs bind task, schedule, todo and sticky to the original request',async()=>{
  const f=fixture();const requestId='new-a',scoped=hash(JSON.stringify(['alice',requestId])),personal=hash(requestId);
  const cases=[['task-lifecycle',{kind:'create',requestId,title:'New',description:''},{status:'applied',taskKey:'formalTask_'+scoped,revision:1},'taskKey'],
    ['schedule-write',{kind:'create',requestId,title:'Meeting',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',location:'',memo:''},{status:'applied',scheduleId:'formalSchedule_'+scoped,revision:1},'scheduleId'],
    ['todo-write',{kind:'create',requestId,text:'New',memo:'',completed:false},{status:'applied',todoId:'formalTodo_'+personal,revision:1},'todoId'],
    ['sticky-write',{kind:'create',requestId,page:1},{status:'applied',noteId:'formalNote_'+personal},'noteId']];
  for(const [route,intent,body,key] of cases){f.state.body=body;assert.deepEqual(await f.transport.writeBoard(scope,route,intent,current),body);f.state.body={...body,[key]:'wrong'};assert.deepEqual(await f.transport.writeBoard(scope,route,intent,current),uncertain);}
});
test('composite task creation must acknowledge both the new task and linked schedule revision',async()=>{
  const f=fixture(),requestId='composite-a';
  const values={title:'New',description:'',assignee:'Alice',category:'Work',status:'\u672a\u7740\u624b',priority:'\u4e2d',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'};
  const intent={kind:'create-from-schedule',requestId,scheduleId:'schedule-a',expectedScheduleRevision:4,values};
  const body={status:'applied',taskKey:'formalTask_'+hash(JSON.stringify(['alice',requestId])),revision:1,scheduleId:'schedule-a',scheduleRevision:5};
  f.state.body=body;assert.deepEqual(await f.transport.writeBoard(scope,'task-lifecycle',intent,current),body);
  f.state.body={...body,scheduleRevision:6};assert.deepEqual(await f.transport.writeBoard(scope,'task-lifecycle',intent,current),uncertain);
});
test('snapshot remains unchanged during credential retrieval; a stale generation cannot dispatch',async()=>{
  const f=fixture(),intent={...edit};f.state.onToken=()=>{intent.title='Changed';};
  assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',intent,current),f.state.body);assert.equal(JSON.parse(f.calls[0].options.body).intent.title,'Updated');
  let active=true;f.state.onToken=()=>{active=false;};assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,()=>active),unavailable);assert.equal(f.calls.length,1);
});
test('post-dispatch account change or lost response is uncertain without automatic retry',async()=>{
  const f=fixture();f.state.onResponse=()=>{f.auth.currentUser={uid:'bob',isAnonymous:false};};assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),uncertain);assert.equal(f.calls.length,1);
  const g=fixture();g.state.onResponse=()=>{throw Error('lost ACK');};assert.deepEqual(await g.transport.writeBoard(scope,'task-edit',edit,current),uncertain);assert.equal(g.calls.length,1);
});
test('recognized definitive error responses retain only their exact status',async()=>{
  const f=fixture();f.state.code=409;f.state.body={status:'conflict'};assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),f.state.body);
  f.state.body={status:'conflict',detail:'internal'};assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),uncertain);
  f.state.code=503;f.state.body={status:'unavailable'};assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),uncertain);
});
test('unverified or logging-out account cannot send mutations',async()=>{
  const f=fixture();f.state.verified=false;assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),unavailable);
  f.state.verified=true;f.state.pending=true;assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',edit,current),unavailable);assert.equal(f.calls.length,0);
});
