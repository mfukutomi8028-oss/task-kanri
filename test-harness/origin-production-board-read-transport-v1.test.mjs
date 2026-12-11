import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionSharedStatusTransportV1} from '../origin-production-shared-status-transport-v1.mjs';

const roomId='room-a',token='synthetic.jwt-token-123456789';
const scope={status:'bound',uid:'alice',roomId,displayName:'Alice',role:'viewer',canWriteShared:false};
const {status,...identity}=scope;
const board={...identity,tasks:[{id:'task-a',title:'Task A',description:'',revision:1,lifecycleStatus:'\u672a\u7740\u624b'}],
  schedules:[],knowledge:[],businessMemos:[],taskStarts:[],todos:[{id:'todo-a',text:'My task',memo:'',completed:false,revision:1}],
  stickyNotes:[],inbox:[],reminders:[],stickyCanvasOrder:[]};
const current=()=>true;
function fixture(){
  const user={uid:'alice',isAnonymous:false},auth={currentUser:user},calls=[];
  const state={pending:false,verified:true,onToken:()=>{},onResponse:()=>{},status:200,response:null};
  const transport=createProductionSharedStatusTransportV1({auth,roomId,apiBaseUrl:'https://api.example',guard:{isPending:()=>state.pending},
    sdk:{async getIdTokenResult(){state.onToken();return {token,signInProvider:'password',claims:{sub:user.uid,email_verified:state.verified}};}},
    fetcher:async(url,options)=>{calls.push({url,options});state.onResponse();return {status:state.status,async json(){return state.response;}};}});
  return {transport,auth,calls,state};
}

test('session bootstrap sends only room ID and accepts the verified matching identity',async()=>{
  const f=fixture();f.state.response={status:'bound',session:{...identity,approved:true}};
  assert.deepEqual(await f.transport.readAccess({uid:'alice',roomId,token}),{...identity,approved:true});
  const {url,options}=f.calls[0];assert.equal(url,'https://api.example/api/v1/board/access');
  assert.deepEqual(JSON.parse(options.body),{roomId});assert.equal(options.headers.authorization,'Bearer '+token);
  assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
  f.state.response={status:'bound',session:{...identity,uid:'bob',approved:true}};
  assert.equal(await f.transport.readAccess({uid:'alice',roomId,token}),null);
});

test('viewer receives a bounded matching board without a shared-write grant',async()=>{
  const f=fixture();f.state.response={status:'ok',board};
  assert.deepEqual(await f.transport.readBoard(scope,current),board);
  assert.equal(f.calls[0].url,'https://api.example/api/v1/board/read');
  assert.deepEqual(JSON.parse(f.calls[0].options.body),{roomId});
  assert.deepEqual(await f.transport.review(scope,{kind:'rename-shared',requestId:'req-a',baseline:['Waiting','\u5b8c\u4e86'],status:'Waiting',nextStatus:'Review'},current),{status:'unavailable'});
  assert.equal(f.calls.length,1);
});

test('board responses reject changed scope, unexpected fields and missing collections',async()=>{
  const f=fixture();
  const missing={...board};delete missing.todos;
  for(const value of [{...board,uid:'bob'},{...board,role:'editor',canWriteShared:true},{...board,internal:{}},missing,
    {...board,todos:[{...board.todos[0],ownerUid:'bob'}]},{...board,tasks:[board.tasks[0],board.tasks[0]]},
    {...board,stickyNotes:Array.from({length:201},(_,i)=>({id:'note-'+i,text:''}))}]){
    f.state.response={status:'ok',board:value};assert.equal(await f.transport.readBoard(scope,current),null);
  }
});

test('private status settings require exact scope and a valid list; missing stays distinct',async()=>{
  const f=fixture();const statuses=['Waiting','\u5b8c\u4e86'];
  f.state.response={status:'ok',scope:identity,settings:{statuses}};
  assert.deepEqual(await f.transport.readStatusSettings(scope,current),{status:'ok',settings:{statuses}});
  assert.equal(f.calls[0].url,'https://api.example/api/v1/board/status-settings');
  f.state.response={status:'ok',scope:identity,settings:null};
  assert.deepEqual(await f.transport.readStatusSettings(scope,current),{status:'ok',settings:null});
  for(const value of [{status:'ok',scope:{...identity,uid:'bob'},settings:{statuses}},
    {status:'ok',scope:identity,settings:{statuses:['Waiting']}},{status:'ok',scope:identity,settings:{statuses,ownerUid:'bob'}}]){
    f.state.response=value;assert.deepEqual(await f.transport.readStatusSettings(scope,current),{status:'unavailable'});
  }
});

test('unverified account or pending logout cannot dispatch board reads',async()=>{
  const f=fixture();f.state.response={status:'ok',board};
  f.state.verified=false;assert.equal(await f.transport.readBoard(scope,current),null);
  f.state.verified=true;f.state.pending=true;assert.equal(await f.transport.readBoard(scope,current),null);
  assert.equal(await f.transport.readAccess({uid:'alice',roomId,token}),null);
  assert.equal(f.calls.length,0);
});

test('account and generation changes during asynchronous reads discard old data',async()=>{
  const f=fixture();f.state.response={status:'ok',board};
  let alive=true;f.state.onToken=()=>{alive=false;};
  assert.equal(await f.transport.readBoard(scope,()=>alive),null);assert.equal(f.calls.length,0);
  alive=true;f.state.onToken=()=>{};f.state.onResponse=()=>{alive=false;};
  assert.equal(await f.transport.readBoard(scope,()=>alive),null);assert.equal(f.calls.length,1);
  alive=true;f.state.onResponse=()=>{f.auth.currentUser={uid:'bob',isAnonymous:false};};
  assert.equal(await f.transport.readBoard(scope,()=>alive),null);
});

test('status settings errors only expose recognized status codes and no raw detail',async()=>{
  const f=fixture();f.state.status=403;f.state.response={status:'forbidden'};
  assert.deepEqual(await f.transport.readStatusSettings(scope,current),{status:'forbidden'});
  f.state.response={status:'forbidden',detail:'private'};
  assert.deepEqual(await f.transport.readStatusSettings(scope,current),{status:'unavailable'});
});

test('a stale access result is discarded even if UID has not changed',async()=>{
  const f=fixture();f.state.response={status:'bound',session:{...identity,approved:true}};
  let alive=true;f.state.onResponse=()=>{alive=false;};
  assert.equal(await f.transport.readAccess({uid:'alice',roomId,token},()=>alive),null);
  f.state.onResponse=()=>{f.auth.currentUser={uid:'alice',isAnonymous:false};};
  assert.equal(await f.transport.readAccess({uid:'alice',roomId,token},current),null);
});

test('only reviewed nested metadata is accepted in a board response',async()=>{
  const f=fixture();
  const editor={revision:1,assignee:'Alice',category:'Work',location:'',memo:''};
  const schedule={id:'schedule-a',title:'Meeting',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',editor};
  const writable={...scope,role:'editor',canWriteShared:true};
  const {status,...writer}=writable;
  f.state.response={status:'ok',board:{...board,...writer,schedules:[schedule]}};
  assert.deepEqual(await f.transport.readBoard(writable,current),f.state.response.board);
  f.state.response.board.schedules=[{...schedule,editor:{...editor,ownerUid:'bob'}}];
  assert.equal(await f.transport.readBoard(writable,current),null);
  f.state.response={status:'ok',board:{...board,schedules:[schedule]}};
  assert.equal(await f.transport.readBoard(scope,current),null);
});

test('invalid bootstrap identity and absent current-generation callback fail closed',async()=>{
  const f=fixture();f.state.response={status:'bound',session:{...identity,approved:true,canWriteShared:true}};
  assert.equal(await f.transport.readAccess({uid:'alice',roomId,token}),null);
  const count=f.calls.length;
  assert.equal(await f.transport.readAccess({uid:'alice',roomId:'room-b',token}),null);
  assert.equal(await f.transport.readBoard(scope),null);
  assert.deepEqual(await f.transport.readStatusSettings(scope),{status:'unavailable'});
  assert.equal(f.calls.length,count);
});
