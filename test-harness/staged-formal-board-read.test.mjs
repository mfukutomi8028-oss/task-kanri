import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345';
const request=(patch={})=>({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic',...patch});
const profile=uid=>({uid,roomId:'room-a',displayName:'Same label',role:uid==='bob'?'viewer':'editor',canWriteShared:uid!=='bob'});
const tasks={'task-a':{id:'task-a',title:'Shared task',description:'Private to projection',revision:1}};
const shared={
 'roomsV2/room-a/shared/schedules':{'schedule-a':{id:'schedule-a',title:'Shared schedule',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00',memo:'Not projected'}},
 'roomsV2/room-a/shared/knowledge':{'knowledge-a':{id:'knowledge-a',title:'Shared knowledge',summary:'Not projected',action:'Not projected'}},
 'roomsV2/room-a/shared/businessMemos':{'memo-a':{id:'memo-a',title:'Shared memo',body:'Not projected',bodyFormat:{runs:[]}}},
 'roomsV2/room-a/shared/taskStarts':{'task-a':{date:'2026-12-03',revision:1,updatedBy:'Same label'},'task-b':{date:'',revision:2}}
};
const sharedProjection={schedules:[{id:'schedule-a',title:'Shared schedule',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00'}],knowledge:[{id:'knowledge-a',title:'Shared knowledge'}],businessMemos:[{id:'memo-a',title:'Shared memo'}],taskStarts:[{id:'task-a',date:'2026-12-03'},{id:'task-b',date:''}]};
const todo=(uid,text)=>({id:'todo-'+uid,ownerUid:uid,owner:'Same label',text,completed:false,order:0,revision:1,memo:'Not projected'});
const sticky=(uid,text)=>({schemaVersion:1,id:'note-'+uid,ownerUid:uid,roomId:'room-a',createdAt:1000,updatedAt:1000,content:{revision:1,text,updatedAt:1000},appearance:{revision:1,color:'lemon',updatedAt:1000},layout:{revision:1,x:24,y:24,width:280,height:220,zIndex:1,page:1,updatedAt:1000},mobile:{revision:1,order:0,updatedAt:1000}});
const inbox=(title)=>({taskId:'task-a',type:'update',title,body:'Not projected',actor:'Same label',createdAt:1000,readAt:0});
const reminder=note=>({at:1796263200000,note,updatedAt:1000});
const privatePath=(uid,key)=>'roomsV2/room-a/personal/'+uid+'/'+key;
function fixture(uid='alice'){
 const reads=[],checks=[];let binding=profile(uid),afterRead=()=>{},failRead=false;
 const data={...structuredClone(shared),'roomsV2/room-a/shared/tasks':structuredClone(tasks),'roomsV2/room-a/personal/alice/todos':{'todo-alice':todo('alice','Alice only')},'roomsV2/room-a/personal/bob/todos':{'todo-bob':todo('bob','Bob only')}};
 for(const [uid,label] of [['alice','Alice'],['bob','Bob']]){
  data[privatePath(uid,'stickyNotes')]={['note-'+uid]:sticky(uid,label+' note')};
  data[privatePath(uid,'inbox')]={['event-'+uid]:inbox(label+' notice')};
  data[privatePath(uid,'reminders')]={'task-a':reminder(label+' reminder')};
 }
 const inspect=async token=>{checks.push(token);return binding?{status:'bound',session:structuredClone(binding)}:{status:'forbidden'};};
 const readCollection=async path=>{reads.push(path);if(failRead)throw Error('raw secret');assert.ok(Object.hasOwn(data,path),'Unexpected read '+path);const value=structuredClone(data[path]);await afterRead();return value;};
 return {reads,checks,data,bind:value=>{binding=value;},afterRead:fn=>{afterRead=fn;},fail:()=>{failRead=true;},run:r=>dispatchFormalPreviewRequest(r,{inspect,readCollection})};
}
function expectJson(response,code,value){assert.ok(response,'formal board route missing');assert.equal(response.code,code);assert.deepEqual(JSON.parse(response.body),value);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);}
const initialStickyEditor={revisions:{content:1,appearance:1,layout:1,mobile:1},formatRuns:[],color:'lemon',layout:{x:24,y:24,width:280,height:220,zIndex:1,page:1},mobileOrder:0};
const expected=uid=>({status:'ok',board:{...profile(uid),tasks:[{id:'task-a',title:'Shared task',description:'Private to projection',revision:1}],...sharedProjection,todos:[{id:'todo-'+uid,text:uid==='bob'?'Bob only':'Alice only',completed:false,memo:'Not projected',revision:1}],stickyNotes:[{id:'note-'+uid,text:uid==='bob'?'Bob note':'Alice note',editor:initialStickyEditor}],stickyCanvasOrder:['note-'+uid],inbox:[{id:'event-'+uid,taskId:'task-a',title:uid==='bob'?'Bob notice':'Alice notice',read:false}],reminders:[{id:'task-a',at:1796263200000,note:uid==='bob'?'Bob reminder':'Alice reminder'}]}});
test('formal board returns only current UID private ToDos and shared task titles for editor and viewer',async()=>{
 for(const uid of ['alice','bob']){const f=fixture(uid);expectJson(await f.run(request()),200,expected(uid));assert.deepEqual(f.reads.sort(),[privatePath(uid,'inbox'),privatePath(uid,'reminders'),privatePath(uid,'stickyNotes'),privatePath(uid,'todos'),'roomsV2/room-a/shared/businessMemos','roomsV2/room-a/shared/knowledge','roomsV2/room-a/shared/schedules','roomsV2/room-a/shared/taskStarts','roomsV2/room-a/shared/tasks']);assert.deepEqual(f.checks,['Bearer synthetic','Bearer synthetic']);}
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
 const f=fixture();for(const path of Object.keys(f.data))f.data[path]=null;expectJson(await f.run(request()),200,{status:'ok',board:{...profile('alice'),tasks:[],todos:[],schedules:[],knowledge:[],businessMemos:[],taskStarts:[],stickyNotes:[],stickyCanvasOrder:[],inbox:[],reminders:[]}});f.fail();expectJson(await f.run(request()),503,{status:'unavailable'});
});
test('formal board rejects excessive response size rather than silently truncating',async()=>{
 const f=fixture();f.data['roomsV2/room-a/shared/tasks']=Object.fromEntries(Array.from({length:501},(_,i)=>['task-'+i,{title:'Task'}]));expectJson(await f.run(request()),503,{status:'unavailable'});
});

const sharedPath=key=>'roomsV2/room-a/shared/'+key;
test('formal shared collections reject malformed records without returning any partial data',async()=>{
 for(const [collection,value] of [
  ['schedules',{'schedule-a':{title:'Schedule',startAt:'invalid',endAt:'2026-12-03T10:00'}}],
  ['schedules',{'schedule-a':{title:'Schedule',startAt:123,endAt:'2026-12-03T10:00'}}],
  ['knowledge',{'knowledge-a':{id:'different',title:'Knowledge'}}],
  ['businessMemos',{'memo-a':{title:42}}],
  ['taskStarts',{'task-a':{date:'2026-02-31'}}],
  ['taskStarts',{'task-a':{date:'2026-13-01'}}],
  ['taskStarts',{'task-a':{revision:1}}],
  ['businessMemos',[]]
 ]){const f=fixture();f.data[sharedPath(collection)]=value;expectJson(await f.run(request()),503,{status:'unavailable'});}
});
test('a single additional shared collection read failure never returns the other collections',async()=>{
 const f=fixture();delete f.data[sharedPath('businessMemos')];expectJson(await f.run(request()),503,{status:'unavailable'});
});
test('the preview cap applies to each new collection, not just tasks',async()=>{
 for(const collection of ['schedules','knowledge','businessMemos','taskStarts']){const f=fixture();f.data[sharedPath(collection)]=Object.fromEntries(Array.from({length:501},(_,i)=>['row-'+i,{title:'Title',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00',date:''}]));expectJson(await f.run(request()),503,{status:'unavailable'});}
});
test('task start date projection preserves explicit empty date and leap-day dates without inventing values',async()=>{
 const f=fixture();f.data[sharedPath('taskStarts')]={'task-a':{date:''},'task-b':{date:'2024-02-29'}};
 const response=await f.run(request());assert.equal(response.code,200);assert.deepEqual(JSON.parse(response.body).board.taskStarts,[{id:'task-a',date:''},{id:'task-b',date:'2024-02-29'}]);
});

test('formal sticky projection rejects wrong or missing owner, wrong room, and malformed content',async()=>{
 for(const patch of [{ownerUid:'bob'},{ownerUid:undefined},{roomId:'other-room'},{id:'foreign-id'},{schemaVersion:2},{content:{text:123}},{content:{text:'x'.repeat(2001)}}]){
  const f=fixture();f.data[privatePath('alice','stickyNotes')]={'note-alice':{...sticky('alice','Private'),...patch}};
  expectJson(await f.run(request()),503,{status:'unavailable'});
 }
});
test('owner-scoped notifications and reminders reject conflicting owner metadata and invalid values',async()=>{
 for(const [key,value] of [
  ['inbox',{...inbox('Notice'),ownerUid:'bob'}],['inbox',{...inbox('Notice'),roomId:'other-room'}],['inbox',{...inbox('Notice'),readAt:-1}],['inbox',{...inbox('Notice'),taskId:''}],['inbox',{...inbox('Notice'),title:'x'.repeat(121)}],
  ['reminders',{...reminder('Note'),ownerUid:'bob'}],['reminders',{...reminder('Note'),at:0}],['reminders',{...reminder('Note'),at:8640000000000001}],['reminders',{...reminder('Note'),note:'x'.repeat(241)}]
 ]){const f=fixture();f.data[privatePath('alice',key)]={'row':value};expectJson(await f.run(request()),503,{status:'unavailable'});}
});
test('private projections preserve empty sticky text and read notifications and empty reminder notes',async()=>{
 const f=fixture();f.data[privatePath('alice','stickyNotes')]={'note-alice':sticky('alice','')};
 f.data[privatePath('alice','inbox')]={'event-alice':{...inbox('Seen'),readAt:2000}};
 f.data[privatePath('alice','reminders')]={'task-a':reminder('')};
 const response=await f.run(request());assert.equal(response.code,200);const board=JSON.parse(response.body).board;
 assert.deepEqual(board.stickyNotes,[{id:'note-alice',text:'',editor:initialStickyEditor}]);assert.deepEqual(board.inbox,[{id:'event-alice',taskId:'task-a',title:'Seen',read:true}]);assert.deepEqual(board.reminders,[{id:'task-a',at:1796263200000,note:''}]);
});
test('a missing or oversized private leaf never returns other user data or a partial board',async()=>{
 for(const key of ['stickyNotes','inbox','reminders']){
  const f=fixture();delete f.data[privatePath('alice',key)];expectJson(await f.run(request()),503,{status:'unavailable'});
  const large=fixture();large.data[privatePath('alice',key)]=Object.fromEntries(Array.from({length:key==='stickyNotes'?201:501},(_,i)=>{const id='row-'+i;return [id,key==='stickyNotes'?{...sticky('alice','Note'),id}:key==='inbox'?inbox('Notice'):reminder('Reminder')];}));expectJson(await large.run(request()),503,{status:'unavailable'});
 }
});

 test('editable records preserve existing text and revisions without exposing other fields',async()=>{
 const f=fixture();const task=f.data[sharedPath('tasks')]['task-a'];task.description='  Existing description\nLine 2  ';task.revision=12;task.history=[{text:'Not returned'}];
 const todo=f.data[privatePath('alice','todos')]['todo-alice'];todo.memo='  Existing memo  ';todo.revision=7;
 const r=await f.run(request());assert.equal(r.code,200);const board=JSON.parse(r.body).board;
 assert.deepEqual(board.tasks,[{id:'task-a',title:'Shared task',description:'  Existing description\nLine 2  ',revision:12}]);
 assert.deepEqual(board.todos,[{id:'todo-alice',text:'Alice only',completed:false,memo:'  Existing memo  ',revision:7}]);
});
test('missing optional editable text becomes empty but invalid revisions or non-text fields deny the projection',async()=>{
 const f=fixture();delete f.data[sharedPath('tasks')]['task-a'].description;delete f.data[privatePath('alice','todos')]['todo-alice'].memo;
 const r=await f.run(request());assert.equal(r.code,200);const board=JSON.parse(r.body).board;assert.equal(board.tasks[0].description,'');assert.equal(board.todos[0].memo,'');
 for(const [path,id,patch] of [[sharedPath('tasks'),'task-a',{revision:undefined}],[sharedPath('tasks'),'task-a',{revision:-1}],[sharedPath('tasks'),'task-a',{description:123}],[privatePath('alice','todos'),'todo-alice',{revision:1.5}],[privatePath('alice','todos'),'todo-alice',{memo:null}],[privatePath('alice','todos'),'todo-alice',{revision:Number.MAX_SAFE_INTEGER}]]){const next=fixture();Object.assign(next.data[path][id],patch);expectJson(await next.run(request()),503,{status:'unavailable'});}
});
