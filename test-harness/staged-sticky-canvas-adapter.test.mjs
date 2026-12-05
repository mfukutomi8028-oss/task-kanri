import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {newSticky} from '../personal-sticky-core-v659.js';
import {planPersonalStickyWrite} from '../security/staged-personal-sticky-write.mjs';
const mod=await import('./staged-auth-ui-v580/formal-sticky-canvas-adapter.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'viewer',displayName:'Same name',canWriteShared:false};
const origin='http://127.0.0.1:12345';
const owner={ownerUid:'alice',ownerRoom:'room-a'};
const layout=(values={x:400,y:80},revision=1)=>({type:'sticky.layout',id:'note-a',...owner,expectedRevision:revision,values});
const createNote=(id,ownerUid,x,order)=>newSticky({id,ownerUid,roomId:'room-a',now:1000,x,y:64,order,page:3}).note;
function fixture(){
 let current=true,failAck=false,failRead=false,foreignRead=false,rejectPublication=false,afterWrite=()=>{},afterRead=()=>{},requestNo=0,board=null;
 let room={access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Same name'},bob:{approved:true,displayName:'Same name'}}},personal:{alice:{stickyNotes:{'note-a':createNote('note-a','alice',320,1024),'note-b':createNote('note-b','alice',24,2048)}},bob:{stickyNotes:{'note-a':createNote('note-a','bob',80,0)}}},shared:{},operations:{}};
 const requests=[],published=[];
 const inspect=async()=>({status:'bound',session:scope});
 const readCollection=async path=>path==='roomsV2/room-a/personal/alice/stickyNotes'?structuredClone(room.personal.alice.stickyNotes):null;
 // The existing real planner, transport and HTTP dispatcher run unchanged;
 // only the authenticated RTDB transaction adapter is synthetic.
 const writeSticky=async({authorizationHeader,roomId,intent})=>{
  assert.equal(authorizationHeader,'Bearer synthetic');assert.equal(roomId,'room-a');
  const result=planPersonalStickyWrite(room,intent,{uid:'alice',roomId,now:2000});
  if(result.action==='commit'){room=result.room;return {status:'applied',noteId:result.noteId};}
  if(result.action==='replayed')return {status:'already-applied',noteId:result.noteId};
  return {status:result.reason==='invalid-intent'?'invalid-request':'conflict'};
 };
 const transport=createFormalBoardTransport({auth:{currentUser:{uid:'alice',isAnonymous:false}},sdk:{async getIdTokenResult(){return {token:'synthetic',signInProvider:'password',claims:{sub:'alice',email_verified:true}};}},guard:{isPending:()=>!current},roomId:'room-a',fetcher:async(path,opts)=>{
  requests.push({path,body:opts.body});
  if(path==='/formal/board'&&failRead)throw Error('Read unavailable');
  const request={method:'POST',pathname:path,origin,originHeader:origin,authorizationHeader:opts.headers.authorization,hasBody:opts.body!==undefined,contentType:opts.headers['content-type'],bodyStream:(async function*(){if(opts.body)yield Buffer.from(opts.body);})()};
  const response=await dispatchFormalPreviewRequest(request,{inspect,readCollection,writeSticky});
  if(path==='/formal/sticky-write'){await afterWrite();if(failAck)throw Error('Lost ACK');}
  if(path==='/formal/board'){await afterRead();if(foreignRead){const parsed=JSON.parse(response.body);parsed.board.uid='bob';return new Response(JSON.stringify(parsed),{status:200});}}
  return new Response(response.body,{status:response.code});
 }});
 assert.equal(typeof mod.createFormalStickyCanvasAdapter,'function','canvas adapter missing');
 const adapter=mod.createFormalStickyCanvasAdapter({scope,getBoard:()=>board,writeBoard:transport.writeBoard,readBoard:transport.readBoard,isCurrent:()=>current,makeRequestId:()=>`canvas-${++requestNo}`,canEdit:r=>Boolean(r?.editor),publishBoard:fresh=>{if(rejectPublication)return false;board=fresh;published.push(structuredClone(fresh));return true;}});
 const load=async()=>{board=await transport.readBoard(scope);requests.length=0;};
 return {adapter,get notes(){return room.personal.alice.stickyNotes;},get bob(){return room.personal.bob.stickyNotes['note-a'];},requests,published,load,board:()=>board,replaceBoard:v=>{board=v;},setFailAck:v=>{failAck=v;},setFailRead:v=>{failRead=v;},setForeignRead:v=>{foreignRead=v;},setRejectPublication:v=>{rejectPublication=v;},afterWrite:f=>{afterWrite=f;},afterRead:f=>{afterRead=f;},revoke:()=>{current=false;},writes:()=>requests.filter(r=>r.path==='/formal/sticky-write').map(r=>JSON.parse(r.body))};
}
test('desktop move sends the captured layout revision and preserves other fields and other owners',async()=>{
 const f=fixture();await f.load();const before=structuredClone(f.notes),bob=structuredClone(f.bob);
 assert.deepEqual(await f.adapter.dispatch(layout()),{ok:true,id:'note-a'});
 assert.deepEqual(f.writes(),[{kind:'update',requestId:'canvas-1',noteId:'note-a',field:'layout',expectedRevision:1,values:{x:400,y:80}}]);
 assert.deepEqual(f.notes['note-a'].layout,{...before['note-a'].layout,x:400,y:80,revision:2,updatedAt:2000});
 for(const group of ['content','appearance','mobile'])assert.deepEqual(f.notes['note-a'][group],before['note-a'][group]);
 assert.deepEqual(f.notes['note-b'],before['note-b']);assert.deepEqual(f.bob,bob);
 assert.equal(f.published.length,1);assert.equal(f.board().stickyNotes.find(r=>r.id==='note-a').editor.layout.x,400);
});
test('resize and page changes reuse layout group and a stale drag is refused without rebasing',async()=>{
 const f=fixture();await f.load();assert.equal((await f.adapter.dispatch(layout({width:360,height:260,page:4}))).ok,true);
 const before=structuredClone(f.notes);assert.deepEqual(await f.adapter.dispatch(layout({x:500},1)),{ok:false,error:'conflict'});assert.deepEqual(f.notes,before);assert.equal(f.writes().length,1);
 assert.equal((await f.adapter.dispatch(layout({x:500},2))).ok,true);assert.equal(f.notes['note-a'].layout.page,4);assert.equal(f.notes['note-a'].layout.width,360);
});
test('remote layout revision change after drag start is rejected by trusted mutation and authoritative state is refreshed',async()=>{
 const f=fixture();await f.load();f.notes['note-a'].layout={...f.notes['note-a'].layout,x:999,revision:2};
 assert.deepEqual(await f.adapter.dispatch(layout()),{ok:false,error:'conflict'});assert.equal(f.notes['note-a'].layout.x,999);assert.equal(f.writes()[0].expectedRevision,1);assert.equal(f.board().stickyNotes.find(r=>r.id==='note-a').editor.layout.x,999);
});
test('lost ACK freezes exact movement intent and prevents a new gesture until identical retry',async()=>{
 const f=fixture();await f.load();f.setFailAck(true);const cmd=layout();
 assert.deepEqual(await f.adapter.dispatch(cmd),{ok:false,error:'unconfirmed'});cmd.values.x=888;
 assert.equal(f.adapter.pendingState(),'unconfirmed');assert.equal(f.notes['note-a'].layout.revision,2);assert.equal(f.published.length,0);
 assert.deepEqual(await f.adapter.dispatch(layout({width:400},2)),{ok:false,error:'unconfirmed'});
 f.setFailAck(false);assert.deepEqual(await f.adapter.retryPending(),{ok:true,id:'note-a'});assert.equal(f.adapter.pendingState(),null);
 assert.equal(f.writes().length,2);assert.deepEqual(f.writes()[0],f.writes()[1]);assert.equal(f.notes['note-a'].layout.x,400);assert.equal(f.notes['note-a'].layout.revision,2);
});
test('confirmed ACK followed by unavailable or foreign read retries read only, never another write',async()=>{
 const f=fixture();await f.load();f.setFailRead(true);
 assert.deepEqual(await f.adapter.dispatch(layout()),{ok:false,error:'readback-unavailable'});assert.equal(f.adapter.pendingState(),'readback');assert.equal(f.published.length,0);
 f.setFailRead(false);f.setForeignRead(true);assert.deepEqual(await f.adapter.retryPending(),{ok:false,error:'readback-unavailable'});assert.equal(f.published.length,0);
 f.setForeignRead(false);assert.deepEqual(await f.adapter.retryPending(),{ok:true,id:'note-a'});assert.equal(f.writes().length,1);assert.equal(f.published.length,1);
});
test('old account response and in-flight parallel gesture cannot publish or send another command',async()=>{
 const f=fixture();await f.load();let release,entered;const ready=new Promise(r=>{entered=r;});f.afterWrite(()=>{entered();return new Promise(r=>{release=r;});});
 const pending=f.adapter.dispatch(layout());await ready;
 assert.deepEqual(await f.adapter.dispatch(layout({x:700})),{ok:false,error:'busy'});
 f.revoke();f.adapter.dispose();release();assert.deepEqual(await pending,{ok:false,error:'unavailable'});assert.equal(f.published.length,0);assert.equal(f.writes().length,1);assert.equal(f.adapter.pendingState(),null);assert.deepEqual(await f.adapter.retryPending(),{ok:false,error:'unavailable'});
});
test('existing panel create, rich content, appearance, mobile and delete map to the same reviewed route',async()=>{
 const f=fixture();await f.load();const created=await f.adapter.dispatch({type:'sticky.create',...owner,page:3});assert.equal(created.ok,true);assert.match(created.id,/^formalNote_[0-9a-f]{64}$/);
 const content={type:'sticky.content',id:created.id,...owner,expectedRevision:1,values:{text:'Hello!',format:{text:'Hello!',runs:[{start:0,end:5,flags:3,color:'blue'}]}}};assert.equal((await f.adapter.dispatch(content)).ok,true);
 assert.equal((await f.adapter.dispatch({type:'sticky.appearance',id:created.id,...owner,expectedRevision:1,values:{color:'mint'}})).ok,true);
 assert.equal((await f.adapter.dispatch({type:'sticky.mobileMove',id:created.id,...owner,direction:'up'})).ok,true);
 assert.equal((await f.adapter.dispatch({type:'sticky.delete',id:created.id,...owner,expectedRevisions:{content:2,appearance:2,layout:1,mobile:2}})).ok,true);
 assert.deepEqual(f.writes().map(c=>c.kind),['create','update','update','move','delete']);assert.deepEqual(f.writes()[3],{kind:'move',requestId:'canvas-4',noteId:created.id,direction:'up',expectedRevision:1,expectedLayoutRevision:1});assert.equal(f.notes[created.id],undefined);
});
test('forged scope, unsupported commands, missing captured revision and foreign IDs never dispatch',async()=>{
 const f=fixture();await f.load();for(const cmd of [{...layout(),ownerUid:'bob'},{...layout(),ownerRoom:'other'},{...layout(),type:'sticky.mobile'},{...layout(),id:'foreign'},{...layout(),expectedRevision:undefined},{...layout(),values:{ownerUid:'bob'}},{...layout(),requestId:'caller-controlled'},{type:'sticky.create',...owner,page:6}])assert.equal((await f.adapter.dispatch(cmd)).ok,false);
 assert.equal(f.writes().length,0);assert.equal(f.published.length,0);
});
test('account switch during confirmed readback prevents prior board publication',async()=>{
 const f=fixture();await f.load();f.afterRead(()=>{f.revoke();f.adapter.dispose();});
 assert.deepEqual(await f.adapter.dispatch(layout()),{ok:false,error:'unavailable'});assert.equal(f.published.length,0);assert.equal(f.adapter.pendingState(),null);
});

test('rejected whole-board publication retains confirmed receipt and retries only the read',async()=>{
 const f=fixture();await f.load();f.setRejectPublication(true);
 assert.deepEqual(await f.adapter.dispatch(layout()),{ok:false,error:'readback-unavailable'});
 assert.equal(f.adapter.pendingState(),'readback');assert.equal(f.published.length,0);assert.equal(f.writes().length,1);
 f.setRejectPublication(false);assert.deepEqual(await f.adapter.retryPending(),{ok:true,id:'note-a'});assert.equal(f.published.length,1);assert.equal(f.writes().length,1);
});

test('panel subscription receives exact own view records with creation order and no invented timestamps',async()=>{
 const f=fixture();await f.load();const snapshots=[];const stop=f.adapter.subscribe(snapshot=>snapshots.push(snapshot));
 assert.deepEqual(snapshots[0],{status:'ready',ownerUid:'alice',ownerRoom:'room-a',notes:[
  {id:'note-a',ownerUid:'alice',roomId:'room-a',creationOrder:0,content:{revision:1,text:''},appearance:{revision:1,color:'lemon'},layout:{revision:1,x:320,y:64,width:280,height:220,zIndex:1,page:3},mobile:{revision:1,order:1024},mobileMoves:['down']},
  {id:'note-b',ownerUid:'alice',roomId:'room-a',creationOrder:1,content:{revision:1,text:''},appearance:{revision:1,color:'lemon'},layout:{revision:1,x:24,y:64,width:280,height:220,zIndex:1,page:3},mobile:{revision:1,order:2048},mobileMoves:['up']}
 ]});
 assert.throws(()=>{snapshots[0].notes[0].layout.x=999;},TypeError);
 await f.adapter.dispatch(layout());assert.equal(snapshots.length,2);assert.equal(snapshots[1].notes[0].layout.revision,2);assert.equal(snapshots[1].notes[0].layout.x,400);
 assert.equal(snapshots[0].notes[0].layout.x,320);stop();await f.adapter.dispatch(layout({x:500},2));assert.equal(snapshots.length,2);
});
test('panel readback publishes stored formatting and no synthetic record after historical deletion',async()=>{
 const f=fixture();await f.load();const snapshots=[];f.adapter.subscribe(v=>snapshots.push(v));
 const text='Hello!',format={text,runs:[{start:0,end:5,flags:3,color:'blue'}]};
 await f.adapter.dispatch({type:'sticky.content',id:'note-a',...owner,expectedRevision:1,values:{text,format}});
 assert.deepEqual(snapshots.at(-1).notes[0].content,{revision:2,text,format:{revision:2,runs:format.runs}});
 f.setFailAck(true);const cmd={type:'sticky.create',...owner,page:3};assert.equal((await f.adapter.dispatch(cmd)).error,'unconfirmed');
 const id=Object.keys(f.notes).find(id=>id.startsWith('formalNote_'));delete f.notes[id];f.setFailAck(false);
 assert.deepEqual(await f.adapter.retryPending(),{ok:true,id});assert.ok(snapshots.at(-1).notes.every(row=>row.id!==id));
});
test('unreviewed or mismatched canvas ordering cannot publish a partial editable board or issue commands',async()=>{
 const f=fixture();await f.load();const valid=structuredClone(f.board()),snapshots=[];f.adapter.subscribe(v=>snapshots.push(v));
 for(const change of [b=>delete b.stickyCanvasOrder,b=>b.stickyCanvasOrder=['note-a','note-a'],b=>b.stickyCanvasOrder=['note-a','foreign'],b=>b.stickyCanvasOrder=['note-a'],b=>b.uid='bob',b=>delete b.stickyNotes[0].editor]){
  const invalid=structuredClone(valid);change(invalid);f.replaceBoard(invalid);f.adapter.refresh();
  assert.deepEqual(snapshots.at(-1),{status:'locked',ownerUid:'',ownerRoom:'',notes:[]});assert.equal((await f.adapter.dispatch(layout())).ok,false);
 }
 assert.equal(f.writes().length,0);f.replaceBoard(valid);f.adapter.refresh();assert.equal(snapshots.at(-1).status,'ready');
});
test('panel subscription clears private records immediately on authority loss and cannot republish old scope',async()=>{
 const f=fixture();await f.load();const snapshots=[];f.adapter.subscribe(v=>snapshots.push(v));
 f.revoke();f.adapter.refresh();assert.deepEqual(snapshots.at(-1),{status:'locked',ownerUid:'',ownerRoom:'',notes:[]});
 assert.equal(snapshots.length,2);f.adapter.refresh();f.adapter.dispose();assert.equal(snapshots.length,2);
 let late;f.adapter.subscribe(v=>{late=v;});assert.deepEqual(late,{status:'locked',ownerUid:'',ownerRoom:'',notes:[]});assert.equal((await f.adapter.dispatch(layout())).ok,false);
});
