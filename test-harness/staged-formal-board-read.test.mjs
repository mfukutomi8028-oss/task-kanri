import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345';
const request=(patch={})=>({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic',...patch});
const profile=uid=>({uid,roomId:'room-a',displayName:'Same label',role:uid==='bob'?'viewer':'editor',canWriteShared:uid!=='bob'});
const tasks={'task-a':{id:'task-a',title:'Shared task',description:'Private to projection',revision:1}};
const todo=(uid,text)=>({id:'todo-'+uid,ownerUid:uid,owner:'Same label',text,completed:false,order:0,revision:1,memo:'Not projected'});
function fixture(uid='alice'){
 const reads=[],checks=[];let binding=profile(uid),afterRead=()=>{},failRead=false;
 const data={'roomsV2/room-a/shared/tasks':tasks,'roomsV2/room-a/personal/alice/todos':{'todo-alice':todo('alice','Alice only')},'roomsV2/room-a/personal/bob/todos':{'todo-bob':todo('bob','Bob only')}};
 const inspect=async token=>{checks.push(token);return binding?{status:'bound',session:structuredClone(binding)}:{status:'forbidden'};};
 const readCollection=async path=>{reads.push(path);if(failRead)throw Error('raw secret');assert.ok(Object.hasOwn(data,path),'Unexpected read '+path);const value=structuredClone(data[path]);await afterRead();return value;};
 return {reads,checks,data,bind:value=>{binding=value;},afterRead:fn=>{afterRead=fn;},fail:()=>{failRead=true;},run:r=>dispatchFormalPreviewRequest(r,{inspect,readCollection})};
}
function expectJson(response,code,value){assert.ok(response,'formal board route missing');assert.equal(response.code,code);assert.deepEqual(JSON.parse(response.body),value);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);}
const expected=uid=>({status:'ok',board:{...profile(uid),tasks:[{id:'task-a',title:'Shared task'}],todos:[{id:'todo-'+uid,text:uid==='bob'?'Bob only':'Alice only',completed:false}]}});
test('formal board returns only current UID private ToDos and shared task titles for editor and viewer',async()=>{
 for(const uid of ['alice','bob']){const f=fixture(uid);expectJson(await f.run(request()),200,expected(uid));assert.deepEqual(f.reads.sort(),['roomsV2/room-a/personal/'+uid+'/todos','roomsV2/room-a/shared/tasks']);assert.deepEqual(f.checks,['Bearer synthetic','Bearer synthetic']);}
});
test('formal board validates origin, bearer and empty body before reads',async()=>{
 const f=fixture();for(const [patch,code,status] of [[{originHeader:'https://other.example'},403,'forbidden'],[{authorizationHeader:undefined},401,'unauthenticated'],[{hasBody:true},400,'invalid-request']])expectJson(await f.run(request(patch)),code,{status});assert.deepEqual(f.reads,[]);assert.deepEqual(f.checks,[]);
});
test('formal board never reads protected collections without a valid current binding',async()=>{
 for(const binding of [null,{...profile('alice'),uid:'../bob'},{...profile('alice'),roomId:'../room'},{...profile('alice'),role:'owner'}]){const f=fixture();f.bind(binding);expectJson(await f.run(request()),403,{status:'forbidden'});assert.deepEqual(f.reads,[]);}
});
test('formal board discards all records if authority changes during read',async()=>{
 for(const binding of [null,profile('bob'),{...profile('alice'),role:'viewer',canWriteShared:false},{...profile('alice'),displayName:'New label'}]){const f=fixture();f.afterRead(()=>f.bind(binding));expectJson(await f.run(request()),403,{status:'forbidden'});assert.equal(f.checks.length,2);}
});
test('malformed or unmigrated own collection fails closed instead of leaking a record with another owner',async()=>{
 for(const value of [{'todo-alice':todo('bob','Foreign')},{'todo-alice':{...todo('alice','Unmigrated'),ownerUid:undefined}},[todo('alice','Array')],{'todo-alice':{...todo('alice','Mismatch'),id:'other'}}]){const f=fixture();f.data['roomsV2/room-a/personal/alice/todos']=value;expectJson(await f.run(request()),503,{status:'unavailable'});}
});
test('null collections are legitimate empty lists and failed reads never return partial data',async()=>{
 const f=fixture();f.data['roomsV2/room-a/shared/tasks']=null;f.data['roomsV2/room-a/personal/alice/todos']=null;expectJson(await f.run(request()),200,{status:'ok',board:{...profile('alice'),tasks:[],todos:[]}});f.fail();expectJson(await f.run(request()),503,{status:'unavailable'});
});
test('formal board rejects excessive response size rather than silently truncating',async()=>{
 const f=fixture();f.data['roomsV2/room-a/shared/tasks']=Object.fromEntries(Array.from({length:501},(_,i)=>['task-'+i,{title:'Task'}]));expectJson(await f.run(request()),503,{status:'unavailable'});
});
