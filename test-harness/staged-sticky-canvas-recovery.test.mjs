import test from 'node:test';
import assert from 'node:assert/strict';
import * as module from './staged-auth-ui-v580/formal-sticky-canvas-adapter.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',displayName:'Same name',role:'viewer',canWriteShared:false};
const note=id=>({id,text:'original',editor:{revisions:{content:1,appearance:1,layout:1,mobile:1},formatRuns:[],color:'lemon',layout:{x:24,y:24,width:280,height:220,zIndex:1,page:1},mobileOrder:0}});
const content=(id,text,expectedRevision=1)=>({type:'sticky.content',id,ownerUid:'alice',ownerRoom:'room-a',expectedRevision,values:{text}});
const layout={type:'sticky.layout',id:'a',ownerUid:'alice',ownerRoom:'room-a',expectedRevision:1,values:{x:80}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const unavailable={ok:false,error:'unavailable'};
function fixture(){
 assert.equal(typeof module.createFormalStickyCanvasService,'function','panel recovery service missing');
 let board={...scope,stickyCanvasOrder:['a','b'],stickyNotes:[note('a'),note('b')]},saved=structuredClone(board),current=true,lost=false,readFails=false,seq=0;
 const requests=[],states=[],receipts=new Map();let gate=null;
 const adapter=module.createFormalStickyCanvasAdapter({scope,getBoard:()=>board,isCurrent:()=>current,makeRequestId:()=>`save-${++seq}`,canEdit:r=>Boolean(r.editor),publishBoard:b=>{board=b;return true;},readBoard:async()=>readFails?null:structuredClone(saved),writeBoard:async(s,route,intent,stillCurrent)=>{
  assert.equal(s.uid,'alice');assert.equal(route,'sticky-write');assert.ok(stillCurrent());requests.push(structuredClone(intent));
  if(gate)await gate;
  const previous=receipts.get(intent.requestId);if(previous)return lost?null:{status:'already-applied',noteId:previous};
  const row=saved.stickyNotes.find(r=>r.id===intent.noteId),field=intent.field;
  if(!row||row.editor.revisions[field]!==intent.expectedRevision)return {status:'conflict'};
  if(field==='content')row.text=intent.values.text;else Object.assign(row.editor.layout,intent.values);
  row.editor.revisions[field]++;receipts.set(intent.requestId,row.id);
  return lost?null:{status:'applied',noteId:row.id};
 }});
 const service=module.createFormalStickyCanvasService({adapter,onState:state=>states.push(state)});
 return {service,requests,states,board:()=>board,saved:()=>saved,lost:v=>{lost=v;},readFails:v=>{readFails=v;},revoke:()=>{current=false;service.dispose();},pause:()=>{let release;gate=new Promise(r=>{release=r;});return ()=>{gate=null;release();};}};
}
test('ordinary panel dispatch completes after authoritative readback',async()=>{
 const f=fixture();assert.deepEqual(await f.service.dispatch(content('a','one')),{ok:true,id:'a'});assert.equal(f.board().stickyNotes[0].text,'one');assert.equal(f.service.state(),'idle');
});
test('lost receipt keeps original panel save awaiting exact retry and allows the next revision',async()=>{
 const f=fixture();f.lost(true);let settled=false;const command=content('a','one');const original=f.service.dispatch(command).then(result=>{settled=true;return result;});
 await tick();assert.equal(f.service.state(),'unconfirmed');assert.equal(settled,false);command.values.text='tampered';
 assert.deepEqual(await f.service.dispatch(layout),{ok:false,error:'busy'});
 f.lost(false);assert.deepEqual(await f.service.retryPending(),{ok:true,id:'a'});assert.deepEqual(await original,{ok:true,id:'a'});
 assert.deepEqual(f.requests[0],f.requests[1]);assert.equal(f.board().stickyNotes[0].editor.revisions.content,2);
 assert.deepEqual(await f.service.dispatch(content('a','two',2)),{ok:true,id:'a'});assert.equal(f.saved().stickyNotes[0].text,'two');assert.equal(f.service.state(),'idle');
});
test('confirmed receipt with unavailable readback retains original promise and only retries read',async()=>{
 const f=fixture();f.readFails(true);let settled=false;const original=f.service.dispatch(content('a','one')).then(result=>{settled=true;return result;});await tick();
 assert.equal(f.service.state(),'readback');assert.equal(settled,false);assert.deepEqual(await f.service.retryPending(),{ok:false,error:'readback-unavailable'});assert.equal(settled,false);
 f.readFails(false);assert.deepEqual(await f.service.retryPending(),{ok:true,id:'a'});assert.deepEqual(await original,{ok:true,id:'a'});assert.equal(f.requests.length,1);
});
test('second note autosave waits for unresolved first note and retains original text',async()=>{
 const f=fixture();f.lost(true);const first=f.service.dispatch(content('a','one'));await tick();const cmd=content('b','other');const second=f.service.dispatch(cmd);cmd.values.text='tampered';await tick();assert.equal(f.requests.length,1);
 f.lost(false);await f.service.retryPending();assert.deepEqual(await first,{ok:true,id:'a'});assert.deepEqual(await second,{ok:true,id:'b'});assert.equal(f.saved().stickyNotes[1].text,'other');assert.equal(f.requests.length,3);
});
test('parallel retry is refused and repeated uncertain response does not settle original',async()=>{
 const f=fixture();f.lost(true);let settled=false;const original=f.service.dispatch(content('a','one')).then(r=>{settled=true;return r;});await tick();const release=f.pause();const retry=f.service.retryPending();assert.deepEqual(await f.service.retryPending(),{ok:false,error:'busy'});release();assert.deepEqual(await retry,{ok:false,error:'unconfirmed'});assert.equal(settled,false);f.lost(false);await f.service.retryPending();assert.deepEqual(await original,{ok:true,id:'a'});
});
test('account disposal settles active and queued commands and prevents late publication',async()=>{
 const f=fixture();const release=f.pause();const first=f.service.dispatch(content('a','one'));const second=f.service.dispatch(content('b','other'));f.revoke();assert.deepEqual(await first,unavailable);assert.deepEqual(await second,unavailable);release();await tick();assert.equal(f.board().stickyNotes[0].text,'original');assert.equal(f.requests.length,1);assert.deepEqual(await f.service.retryPending(),unavailable);assert.equal(f.service.state(),'disposed');
});
test('definitive conflict resolves without retry and preserves remote winner',async()=>{
 const f=fixture();f.saved().stickyNotes[0].editor.revisions.content=2;f.saved().stickyNotes[0].text='remote';assert.deepEqual(await f.service.dispatch(content('a','one')),{ok:false,error:'conflict'});assert.equal(f.board().stickyNotes[0].text,'remote');assert.equal(f.service.state(),'idle');assert.equal(f.requests.length,1);
});
