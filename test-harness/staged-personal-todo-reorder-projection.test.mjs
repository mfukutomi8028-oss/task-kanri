import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {planPersonalTodoWrite} from '../security/staged-personal-todo-write.mjs';
const origin='http://127.0.0.1:12345',uid='alice',roomId='room-a',now=3000;
const todo=(id,order,patch={})=>({id,ownerUid:uid,owner:'Private owner',text:id,memo:'Memo',completed:false,completedAt:0,order,createdAt:1000,updatedAt:2000,revision:1,...patch});
const sample=()=>({c:todo('c',2048),done:todo('done',-4096,{completed:true,completedAt:2000}),b:todo('b',1024),a:todo('a',0)});
function fixture(todos=sample(),clock=now){
 let state={access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Member'},bob:{approved:true,displayName:'Member'}}},personal:{alice:{todos},bob:{todos:{foreign:todo('foreign',0,{ownerUid:'bob'})}}},shared:{tasks:{}}};
 const calls=[];let inspections=0,stopAfterWrite=false;
 const inspect=async token=>{assert.equal(token,'Bearer synthetic');inspections++;return stopAfterWrite&&calls.length?{status:'forbidden'}:{status:'bound',session:{uid,roomId,displayName:'Member',role:'viewer',canWriteShared:false}};};
 const readCollection=async path=>{assert.ok(path.startsWith('roomsV2/room-a/shared/')||path.startsWith('roomsV2/room-a/personal/alice/'));return path.endsWith('/alice/todos')?structuredClone(state.personal.alice.todos):null;};
 // The trusted planner is real; only the transport to the emulator/transaction is synthetic.
 const writeTodo=async ({authorizationHeader,roomId:room,intent})=>{assert.equal(authorizationHeader,'Bearer synthetic');assert.equal(room,roomId);calls.push(structuredClone(intent));const result=planPersonalTodoWrite(state,intent,{uid,now:clock});if(result.action==='commit'){state=result.room;return {status:'applied',todoId:result.todoId,revision:result.revision};}if(result.action==='replayed')return {status:'already-applied',todoId:result.todoId,revision:result.revision};return {status:result.reason==='invalid-intent'?'invalid-request':'conflict'};};
 const run=async(intent)=>{const request={method:'POST',pathname:intent?'/formal/todo-write':'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic',...(intent?{hasBody:true,contentType:'application/json',bodyStream:(async function*(){yield Buffer.from(JSON.stringify(intent));})()}: {})};const result=await dispatchFormalPreviewRequest(request,{inspect,readCollection,writeTodo,now:()=>clock});assert.equal(result.headers['cache-control'],'no-store');return {code:result.code,body:JSON.parse(result.body)};};
 return {run,calls,state:()=>state,setClock:value=>{clock=value;},stopAfterWrite:()=>{stopAfterWrite=true;}};
}
const ids=board=>board.todos.map(row=>row.id);
const command=(board,patch={})=>({kind:'reorder',requestId:'moveA',todoId:'b',expectedRevision:1,direction:'up',baseline:board.todos.filter(row=>!row.completed).map(row=>[row.id,row.revision]),...patch});
test('formal board returns active ToDos in trusted order, with minimal projection and a reorder hint',async()=>{
 const f=fixture(),result=await f.run();assert.equal(result.code,200);const board=result.body.board;
 assert.deepEqual(ids(board),['a','b','c','done']);assert.equal(board.todoReorderAvailable,true);
 assert.deepEqual(board.todos[0],{id:'a',text:'a',completed:false,memo:'Memo',revision:1});assert.equal(board.canWriteShared,false);
});
test('read projection and actual reorder planner agree through HTTP save and readback, including immutable retry',async()=>{
 const f=fixture(),before=structuredClone(f.state()),board=(await f.run()).body.board;
 const intent=command(board);assert.deepEqual(await f.run(intent),{code:200,body:{status:'applied',todoId:'b',revision:2}});
 const next=(await f.run()).body.board;assert.deepEqual(ids(next),['b','a','c','done']);assert.deepEqual(next.todos.map(r=>r.revision),[2,2,1,1]);
 const saved=structuredClone(f.state());assert.deepEqual(await f.run(intent),{code:200,body:{status:'already-applied',todoId:'b',revision:2}});assert.deepEqual(f.state(),saved);
 assert.deepEqual(f.state().personal.bob,before.personal.bob);assert.deepEqual(f.state().personal.alice.todos.done,before.personal.alice.todos.done);
 assert.deepEqual(await f.run({...intent,requestId:'stale'}),{code:409,body:{status:'conflict'}});
});
test('ties use creation time then ID exactly as the trusted planner and missing ordering is read-only',async()=>{
 const f=fixture({c:todo('c',0,{createdAt:2000}),b:todo('b',0),a:todo('a',0)});const board=(await f.run()).body.board;
 assert.deepEqual(ids(board),['a','b','c']);assert.equal(board.todoReorderAvailable,true);
 assert.equal((await f.run(command(board))).code,200);assert.deepEqual(ids((await f.run()).body.board),['b','a','c']);
 const legacy=fixture({a:todo('a',undefined),b:todo('b',0)});const old=await legacy.run();assert.equal(old.code,200);assert.deepEqual(ids(old.body.board),['a','b']);assert.equal(old.body.board.todoReorderAvailable,undefined);
});
test('single active item, exhausted revision or oversized serialized baseline does not advertise reorder',async()=>{
 for(const todos of [{a:todo('a',0),done:todo('done',1,{completed:true})},{a:todo('a',0,{revision:Number.MAX_SAFE_INTEGER-1}),b:todo('b',1)},Object.fromEntries(Array.from({length:25},(_,i)=>{const id=String(i).padStart(2,'0')+'x'.repeat(730);return [id,todo(id,i,{text:'Short'})];}))]){
  const f=fixture(todos),result=await f.run();assert.equal(result.code,200);assert.equal(result.body.board.todoReorderAvailable,undefined);assert.equal(result.body.board.todos.length,Object.keys(todos).length);
 }
});
test('foreign data is never projected and a lost post-commit authority check never returns a successful ACK',async()=>{
 const foreign=fixture({a:todo('a',0,{ownerUid:'bob'}),b:todo('b',1)});assert.deepEqual(await foreign.run(),{code:503,body:{status:'unavailable'}});
 const f=fixture(),board=(await f.run()).body.board;f.stopAfterWrite();const outcome=await f.run(command(board));assert.deepEqual(outcome,{code:503,body:{status:'indeterminate',retrySameRequestId:true}});assert.deepEqual(f.state().personal.alice.todos.b.revision,2);
});
test('drag capability is advertised only if the complete placement request fits the HTTP limit',async()=>{
 const short=fixture();const board=(await short.run()).body.board;
 assert.equal(board.todoDropAvailable,true);
 const move={kind:'reorder',requestId:'dropA',todoId:'c',expectedRevision:1,targetId:'a',after:false,baseline:[['a',1],['b',1],['c',1]]};
 assert.deepEqual(await short.run(move),{code:200,body:{status:'applied',todoId:'c',revision:2}});
 assert.deepEqual(ids((await short.run()).body.board),['c','a','b','done']);
 const long=Object.fromEntries(Array.from({length:20},(_,i)=>{const id=String(i).padStart(2,'0')+'x'.repeat(730);return [id,todo(id,i,{text:'Short'})];}));
 const large=(await fixture(long).run()).body.board;assert.equal(large.todoReorderAvailable,true);assert.equal(large.todoDropAvailable,undefined);assert.equal(large.todos.length,20);
});

const jstMidnight=Date.parse('2026-12-03T00:00:00+09:00');
const todayTodo=(id,order,completedAt=jstMidnight)=>todo(id,order,{completed:true,completedAt});
test('completed-day projection identifies the current server day without exposing raw completion timestamps',async()=>{
 const f=fixture({b:todayTodo('b',1024),archive:todayTodo('archive',-2048,jstMidnight-1),c:todayTodo('c',2048),active:todo('active',-1024),a:todayTodo('a',0)},jstMidnight+1000);
 const board=(await f.run()).body.board;
 assert.deepEqual(ids(board),['active','a','b','c','archive']);assert.equal(board.todoCompletedReorderDay,'2026-12-03');assert.equal(board.todoCompletedDropAvailable,true);
 assert.deepEqual(board.todos.filter(row=>row.completedToday).map(row=>row.id),['a','b','c']);
 assert.deepEqual(board.todos[1],{id:'a',text:'a',completed:true,memo:'Memo',revision:1,completedToday:true});
 assert.equal(board.todoReorderAvailable,undefined);
 const intent={kind:'reorder',requestId:'doneMove',todoId:'b',expectedRevision:1,direction:'up',segment:'completed-today',day:board.todoCompletedReorderDay,baseline:[['a',1],['b',1],['c',1]]};
 const before=structuredClone(f.state());assert.deepEqual(await f.run(intent),{code:200,body:{status:'applied',todoId:'b',revision:2}});
 const fresh=(await f.run()).body.board;assert.deepEqual(ids(fresh),['active','b','a','c','archive']);assert.deepEqual(fresh.todos.map(row=>row.revision),[1,2,2,1,1]);
 assert.deepEqual(f.state().personal.alice.todos.archive,before.personal.alice.todos.archive);
 f.setClock(jstMidnight+86400000);const tomorrow=(await f.run()).body.board;
 assert.equal(tomorrow.todoCompletedReorderDay,undefined);assert.equal(tomorrow.todoCompletedDropAvailable,undefined);assert.ok(tomorrow.todos.every(row=>!row.completedToday));
 assert.deepEqual(await f.run(intent),{code:200,body:{status:'already-applied',todoId:'b',revision:2}});assert.deepEqual(await f.run({...intent,requestId:'newStale'}),{code:409,body:{status:'conflict'}});
});
test('completed-day hint fails closed for malformed completion or exhausted revision, preserving read access and active moves',async()=>{
 for(const b of [todayTodo('b',1,-1),todayTodo('b',1,jstMidnight+2000),{...todayTodo('b',1),revision:Number.MAX_SAFE_INTEGER-1}]){
  const f=fixture({a:todayTodo('a',0),b,x:todo('x',0),y:todo('y',1)},jstMidnight+1000),result=await f.run();
  assert.equal(result.code,200);assert.equal(result.body.board.todos.length,4);assert.equal(result.body.board.todoCompletedReorderDay,undefined);assert.equal(result.body.board.todoCompletedDropAvailable,undefined);assert.equal(result.body.board.todoReorderAvailable,true);
 }
});
test('completed-day placement has a separately bounded payload',async()=>{
 const long=Object.fromEntries(Array.from({length:20},(_,i)=>{const id=String(i).padStart(2,'0')+'x'.repeat(730);return [id,{...todayTodo(id,i),text:'Short'}];}));
 const f=fixture(long,jstMidnight+1000),board=(await f.run()).body.board;
 assert.equal(board.todoCompletedReorderDay,'2026-12-03');assert.equal(board.todoCompletedDropAvailable,undefined);assert.equal(board.todos.filter(row=>row.completedToday).length,20);
});
