import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345',authorizationHeader='Bearer synthetic-token-alice';
const task={taskKey:'task-a',requestId:'editA',expectedRevision:1,title:'Updated',description:'Details'};
const todo={kind:'create',requestId:'createA',text:'Private',memo:'Memo',completed:false};
const taskAck={status:'updated',taskKey:'task-a',revision:2};
const todoAck={status:'applied',todoId:'formalTodo_demo',revision:1};
const account=(role='editor')=>({status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',role,canWriteShared:role!=='viewer'}});
const bytes=value=>Buffer.from(JSON.stringify(value),'utf8');
async function* stream(...chunks){yield* chunks;}
const request=(kind,intent,patch={})=>({method:'POST',pathname:'/formal/'+kind,origin,originHeader:origin,authorizationHeader,hasBody:true,contentType:'application/json',bodyStream:stream(bytes(intent)),...patch});
function fixture(role='editor'){
 let current=account(role),afterWrite=()=>{},reply,reads=0;const writes=[],checks=[];
 const inspect=async header=>{checks.push(header);return structuredClone(current);};
 const writer=kind=>async req=>{writes.push([kind,structuredClone(req)]);await afterWrite();return reply??(kind==='task'?taskAck:todoAck);};
 return {checks,writes,setCurrent:value=>{current=value;},setReply:value=>{reply=value;},afterWrite:fn=>{afterWrite=fn;},run:r=>dispatchFormalPreviewRequest(r,{inspect,writeTask:writer('task'),writeTodo:writer('todo'),readCollection:()=>{reads++;throw Error('unexpected read');}}),reads:()=>reads};
}
function expectJson(result,code,body){assert.ok(result,'write route missing');assert.equal(result.code,code);assert.deepEqual(JSON.parse(result.body),body);assert.equal(result.headers['cache-control'],'no-store');assert.equal(result.headers['set-cookie'],undefined);}
const unknown={status:'indeterminate',retrySameRequestId:true};
test('task edit forwards only the authenticated room and parsed intent and sanitizes success',async()=>{
 const f=fixture();f.setReply({...taskAck,secret:'not returned'});expectJson(await f.run(request('task-edit',task)),200,taskAck);
 assert.deepEqual(f.writes,[['task',{roomId:'room-a',authorizationHeader,intent:task}]]);assert.deepEqual(f.checks,[authorizationHeader,authorizationHeader]);assert.equal(f.reads(),0);
});
test('viewer cannot edit shared task but can submit own personal ToDo',async()=>{
 const f=fixture('viewer');expectJson(await f.run(request('task-edit',task)),403,{status:'forbidden'});assert.deepEqual(f.writes,[]);
 expectJson(await f.run(request('todo-write',todo)),200,todoAck);assert.deepEqual(f.writes,[['todo',{roomId:'room-a',authorizationHeader,intent:todo}]]);
});
test('origin and bearer are required before consuming the body or invoking a writer',async()=>{
 const f=fixture();let consumed=false;async function* forbidden(){consumed=true;yield bytes(task);}
 for(const [patch,code,status] of [[{originHeader:'https://other.test'},403,'forbidden'],[{authorizationHeader:undefined},401,'unauthenticated']])expectJson(await f.run(request('task-edit',task,{bodyStream:forbidden(),...patch})),code,{status});
 assert.equal(consumed,false);assert.deepEqual(f.writes,[]);assert.deepEqual(f.checks,[]);
});
test('malformed, absent, non-object, oversized or invalid UTF-8 bodies never reach writer',async()=>{
 const f=fixture();for(const patch of [{hasBody:false},{contentType:'text/plain'},{bodyStream:stream(Buffer.from('{'))},{bodyStream:stream(Buffer.from('[]'))},{bodyStream:stream(Buffer.from('null'))},{bodyStream:stream(Buffer.from('"'+ 'a'.repeat(16384)+'"'))},{bodyStream:stream(Buffer.from([123,34,255,34,58,49,125]))}])expectJson(await f.run(request('task-edit',task,patch)),400,{status:'invalid-request'});assert.deepEqual(f.writes,[]);
});
test('split UTF-8 chunks preserve exact Japanese command',async()=>{
 const f=fixture();const intent={...task,title:'\u66f4\u65b0'};const encoded=bytes(intent);const i=encoded.indexOf(Buffer.from('\u66f4'));expectJson(await f.run(request('task-edit',intent,{contentType:'application/json; charset=utf-8',bodyStream:stream(encoded.subarray(0,i+1),encoded.subarray(i+1))})),200,taskAck);assert.deepEqual(f.writes[0][1].intent,intent);
});
test('inactive or malformed authority cannot reach the writer',async()=>{
 for(const [value,code,status] of [[{status:'forbidden'},403,'forbidden'],[{status:'unauthenticated'},401,'unauthenticated'],[{status:'unavailable'},503,'unavailable'],[{...account(),session:{...account().session,roomId:'../bad'}},403,'forbidden']]){const f=fixture();f.setCurrent(value);expectJson(await f.run(request('todo-write',todo)),code,{status});assert.deepEqual(f.writes,[]);}
});
test('writer result conflict and authentication errors stay distinct and contain no record data',async()=>{
 for(const [status,code] of [['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503]]){const f=fixture();f.setReply({status,secret:'private'});expectJson(await f.run(request('todo-write',todo)),code,{status});}
});
test('lost ACK, thrown mutation, or malformed success never reports failure as definite or fabricates success',async()=>{
 for(const result of [{status:'indeterminate',retrySameRequestId:true},{status:'updated',taskKey:'other',revision:2},{status:'updated',taskKey:'task-a',revision:3},{status:'ok'}]){const f=fixture();f.setReply(result);expectJson(await f.run(request('task-edit',task)),503,unknown);}
 const f=fixture();f.afterWrite(()=>{throw Error('lost ACK');});expectJson(await f.run(request('task-edit',task)),503,unknown);
});
test('withdrawn approval or changed role during successful write hides historical ACK and signals uncertainty',async()=>{
 for(const next of [{status:'forbidden'},account('viewer')]){const f=fixture();f.afterWrite(()=>f.setCurrent(next));expectJson(await f.run(request('task-edit',task)),503,unknown);assert.equal(f.writes.length,1);}
});
test('private edit and delete require exact historical ACK key and revision; replay uses same intent',async()=>{
 const f=fixture('viewer');const edit={kind:'update',requestId:'editA',todoId:'own',expectedRevision:2,text:'Updated',memo:'Keep',completed:true};
 f.setReply({status:'already-applied',todoId:'own',revision:3,secret:'not returned'});expectJson(await f.run(request('todo-write',edit)),200,{status:'already-applied',todoId:'own',revision:3});
 f.setReply({status:'applied',todoId:'foreign',revision:3});expectJson(await f.run(request('todo-write',edit)),503,unknown);
 const remove={kind:'delete',requestId:'removeA',todoId:'own',expectedRevision:3};f.setReply({status:'applied',todoId:'own',revision:4});expectJson(await f.run(request('todo-write',remove)),200,{status:'applied',todoId:'own',revision:4});
});
