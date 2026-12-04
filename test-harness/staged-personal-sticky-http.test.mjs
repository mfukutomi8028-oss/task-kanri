import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345',token='Bearer synthetic';
const create={kind:'create',requestId:'stickyCreateA',page:2};
const createdId='formalNote_bcb5287209c482470408dbe5412807624c7bede9c788675123ee34467bb0a0e9';
const update={kind:'update',requestId:'stickyUpdateA',noteId:'note-a',field:'content',expectedRevision:1,values:{text:'Private note',format:null}};
const move={kind:'move',requestId:'stickyMoveA',noteId:'note-a',direction:'up',expectedRevision:1,expectedLayoutRevision:2};
const remove={kind:'delete',requestId:'stickyDeleteA',noteId:'note-a',expectedRevisions:{content:2,appearance:1,layout:2,mobile:1}};
const account=(role='viewer',uid='alice')=>({status:'bound',session:{uid,roomId:'room-a',displayName:'Synthetic',role,canWriteShared:role!=='viewer'}});
const bytes=value=>Buffer.from(JSON.stringify(value),'utf8');
async function* stream(value){yield value;}
function request(intent,patch={}){return {method:'POST',pathname:'/formal/sticky-write',origin,originHeader:origin,authorizationHeader:token,hasBody:true,contentType:'application/json',bodyStream:stream(bytes(intent)),...patch};}
function fixture(){
 let scope=account(),reply,afterWrite=()=>{};const writes=[],checks=[];
 const inspect=async header=>{checks.push(header);return structuredClone(scope);};
 const writeSticky=async req=>{writes.push(structuredClone(req));await afterWrite();return reply??{status:'applied',noteId:req.intent.kind==='create'?createdId:req.intent.noteId};};
 const run=(r,extra={})=>dispatchFormalPreviewRequest(r,{inspect,writeSticky,writeTodo:()=>{throw Error('wrong writer');},writeTask:()=>{throw Error('wrong writer');},writeLifecycle:()=>{throw Error('wrong writer');},readCollection:()=>{throw Error('unexpected read');},...extra});
 return {run,writes,checks,setScope:v=>{scope=v;},setReply:v=>{reply=v;},afterWrite:f=>{afterWrite=f;}};
}
function check(response,code,body){assert.ok(response,'sticky write route missing');assert.equal(response.code,code);assert.deepEqual(JSON.parse(response.body),body);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);}
const unknown={status:'indeterminate',retrySameRequestId:true};
test('viewer sends own sticky create, update, move and delete to the scoped writer and receives a minimal historical ACK',async()=>{
 const f=fixture();for(const [command,id] of [[create,createdId],[update,'note-a'],[move,'note-a'],[remove,'note-a']]){
  f.setReply({status:'applied',noteId:id,privateRecord:{text:'not returned'}});check(await f.run(request(command)),200,{status:'applied',noteId:id});
  f.setReply({status:'already-applied',noteId:id});check(await f.run(request(command)),200,{status:'already-applied',noteId:id});
 }
 assert.deepEqual(f.writes,[create,create,update,update,move,move,remove,remove].map(intent=>({authorizationHeader:token,roomId:'room-a',intent})));assert.equal(f.checks.length,16);
});
test('sticky route accepts a bounded rich-text command above the ordinary write cap and forwards its exact UTF-8 body',async()=>{
 const f=fixture();const text='\u3042'.repeat(2000),runs=Array.from({length:512},(_,i)=>({start:i,end:i+1,flags:i%2?1:2,color:i%2?'red':'blue',size:'large'}));
 const command={...update,values:{text,format:{text,runs}}};assert.ok(bytes(command).length>16384);assert.ok(bytes(command).length<131072);
 check(await f.run(request(command)),200,{status:'applied',noteId:'note-a'});assert.deepEqual(f.writes[0].intent,command);
 check(await f.run(request(command,{pathname:'/formal/todo-write'})),400,{status:'invalid-request'});
});
test('wrong origin, absent bearer, rejected authority and missing writer fail before mutation',async()=>{
 const f=fixture();let consumed=false;async function* body(){consumed=true;yield bytes(create);}
 check(await f.run(request(create,{originHeader:'https://other.test',bodyStream:body()})),403,{status:'forbidden'});
 check(await f.run(request(create,{authorizationHeader:undefined,bodyStream:body()})),401,{status:'unauthenticated'});assert.equal(consumed,false);
 f.setScope({status:'forbidden'});check(await f.run(request(create)),403,{status:'forbidden'});assert.deepEqual(f.writes,[]);
 check(await f.run(request(create),{writeSticky:undefined}),503,{status:'unavailable'});
});
test('absent, non-JSON, malformed UTF-8 or oversized sticky body never reaches the writer',async()=>{
 const f=fixture();for(const patch of [{hasBody:false},{contentType:'text/plain'},{bodyStream:stream(Buffer.from('{'))},{bodyStream:stream(Buffer.from('[]'))},{bodyStream:stream(Buffer.from([123,34,255,34,58,49,125]))},{bodyStream:stream(bytes({text:'x'.repeat(131072)}))}])check(await f.run(request(create,patch)),400,{status:'invalid-request'});
 assert.deepEqual(f.writes,[]);
});
test('sticky errors remain distinct while unexpected or mismatched ACK is indeterminate',async()=>{
 const f=fixture();for(const [status,code] of [['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503]]){
  f.setReply({status,noteId:'private'});check(await f.run(request(update)),code,{status});
 }
 for(const reply of [{status:'applied',noteId:'wrong'},{status:'updated',noteId:createdId},{status:'applied',noteId:'constructor'},{status:'applied'},{status:'indeterminate',retrySameRequestId:true}]){
  f.setReply(reply);check(await f.run(request(create)),503,unknown);
 }
 f.setReply({status:'applied',noteId:createdId});check(await f.run(request({...update,noteId:'note-a'})),503,unknown);
});
test('post-commit scope or role loss hides sticky ACK and thrown writer is indeterminate',async()=>{
 for(const next of [{status:'forbidden'},account('editor'),account('viewer','bob')]){
  const f=fixture();f.afterWrite(()=>f.setScope(next));check(await f.run(request(update)),503,unknown);assert.equal(f.writes.length,1);
 }
 const f=fixture();f.afterWrite(()=>{throw Error('lost ACK');});check(await f.run(request(update)),503,unknown);
});
