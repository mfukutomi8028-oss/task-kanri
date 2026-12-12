import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardPersonalStickyStore} from '../personal-sticky-store-v659.js';
import {newSticky} from '../personal-sticky-core-v659.js';

const room='room-a',uid='alice',prefix='boardPrivateV1/room-a/alice/stickyNotes';
const base=newSticky({id:'note-a',ownerUid:uid,roomId:room,now:1000}).note;
function fixture({role='viewer',ready=false,mode='remote-loading',readOnly=false,noWriter=false}={}){
 const scope=Object.freeze({status:'bound',roomId:room,uid,role,displayName:'Alice'});
 let current=scope,gate=ready,connection=mode,db={},hold=null;
 const watches=[],calls=[],local=[],seen=[],rows=new Map([[prefix+'/note-a',structuredClone(base)]]);
 const sdk={ref(database,path){assert.equal(database,db);return path;},onValue(path,receive,fail){const w={path,receive,fail,stops:0};watches.push(w);return()=>w.stops++;},
  async runTransaction(path,apply,options){calls.push({path,options});const task=hold;hold=null;return task?task(path,apply):commit(path,apply);}};
 const commit=(path,apply)=>{const next=apply(rows.get(path)??null);if(next===undefined)return {committed:false,snapshot:{val:()=>rows.get(path)??null}};if(next===null)rows.delete(path);else rows.set(path,structuredClone(next));return {committed:true,snapshot:{val:()=>next}};};
 if(noWriter)delete sdk.runTransaction;
 const store=createBoardPersonalStickyStore({roomId:room,accountScope:scope,readScope:()=>current,readOnly,canWriteFormal:(bound,database)=>gate&&connection==='remote-online'&&current===scope&&bound===scope&&database===db,storage:{getItem:key=>{local.push(['get',key]);return null;},setItem:(...args)=>local.push(['set',...args])}});
 store.subscribe(s=>seen.push(s));
 const sync=()=>store.setContext({accountScope:current,user:'Other display name',mode:connection,database:db,firebase:sdk});sync();
 const emit=(w=watches.at(-1))=>w?.receive({val:()=>Object.fromEntries([...rows].map(([path,note])=>[path.slice(prefix.length+1),structuredClone(note)]))});emit();
 const send=(type,fields={})=>store.dispatch({type,id:'note-a',ownerUid:uid,ownerRoom:room,...fields});
 return {store,watches,calls,local,seen,rows,send,emit,sync,commit,hold:fn=>{hold=fn;},policy:(next,mode='remote-online')=>{gate=next;connection=mode;sync();},retire:()=>{current=null;},scope};
}
test('read while write gate is closed, then notify editable policy without resubscribing',async()=>{
 const f=fixture();assert.equal(f.store.readSnapshot().status,'ready');assert.equal(f.store.readSnapshot().readOnly,true);assert.equal(f.store.readSnapshot().notes[0].id,'note-a');
 for(const type of ['sticky.create','sticky.content','sticky.appearance','sticky.layout','sticky.mobile','sticky.mobileMove','sticky.delete'])assert.equal((await f.send(type)).error,'write-not-available');
 assert.deepEqual(f.calls,[]);const seen=f.seen.length;
 f.policy(true);assert.equal(f.watches.length,1);assert.equal(f.watches[0].stops,0);assert.notEqual(f.store.readSnapshot().readOnly,true);assert.equal(f.seen.length,seen+1);assert.notEqual(f.seen.at(-1).readOnly,true);
 f.sync();assert.equal(f.seen.length,seen+1);f.policy(false);assert.equal(f.store.readSnapshot().readOnly,true);assert.equal(f.watches.length,1);assert.equal(f.store.readSnapshot().notes.length,1);assert.equal(f.seen.length,seen+2);
});
test('viewer can create, edit formatted text and edit layout/color/order on own UID path',async()=>{
 const f=fixture({ready:true,mode:'remote-online'});
 const created=await f.send('sticky.create',{page:3});assert.equal(created.ok,true);assert.equal(created.note.ownerUid,uid);assert.equal(created.note.layout.page,3);
 const edited=await f.send('sticky.content',{expectedRevision:1,values:{text:'Important',format:{text:'Important',runs:[{start:0,end:9,flags:1,color:'blue'}]}}});assert.equal(edited.ok,true);assert.deepEqual(edited.note.content.format,{revision:2,runs:[{start:0,end:9,flags:1,color:'blue'}]});assert.deepEqual(edited.note.layout,base.layout);
 for(const [type,values] of [['sticky.appearance',{color:'mint'}],['sticky.layout',{x:200,page:2}],['sticky.mobile',{order:2048}]])assert.equal((await f.send(type,{expectedRevision:1,values})).ok,true);
 const saved=f.rows.get(prefix+'/note-a');assert.equal(saved.content.revision,2);assert.equal(saved.appearance.color,'mint');assert.equal(saved.layout.page,2);assert.equal(saved.mobile.order,2048);
 assert.equal((await f.send('sticky.delete',{expectedRevisions:{content:1,appearance:2,layout:2,mobile:2}})).error,'conflict');
 assert.equal((await f.send('sticky.delete',{expectedRevisions:{content:2,appearance:2,layout:2,mobile:2}})).ok,true);assert.equal(f.rows.has(prefix+'/note-a'),false);
 assert.ok(f.calls.every(c=>c.path.startsWith(prefix+'/')&&c.options.applyLocally===false));assert.deepEqual(f.local,[]);
});
test('closed gate with readable online state blocks transactions even on old command owner',async()=>{
 const f=fixture({mode:'remote-online'});assert.equal(f.store.readSnapshot().readOnly,true);assert.equal((await f.send('sticky.content',{expectedRevision:1,values:{text:'No'}})).error,'write-not-available');assert.deepEqual(f.calls,[]);assert.equal(f.rows.get(prefix+'/note-a').content.text,'');
});
test('gate closing before retry or after commit does not report successful stale writes',async()=>{
 const f=fixture({ready:true,mode:'remote-online'});f.hold((path,apply)=>{f.policy(false);return f.commit(path,apply);});assert.equal((await f.send('sticky.content',{expectedRevision:1,values:{text:'No'}})).error,'write-not-available');assert.equal(f.rows.get(prefix+'/note-a').content.text,'');
 f.policy(true);f.hold((path,apply)=>{const result=f.commit(path,apply);f.policy(false);return result;});assert.equal((await f.send('sticky.content',{expectedRevision:1,values:{text:'Committed before close'}})).error,'write-not-available');assert.equal(f.rows.get(prefix+'/note-a').content.text,'Committed before close');assert.equal(f.store.readSnapshot().readOnly,true);
});
test('queued authenticated command is detached from mutable editor input',async()=>{
 const f=fixture({ready:true,mode:'remote-online'});let resume;f.hold((path,apply)=>new Promise(resolve=>{resume=()=>resolve(f.commit(path,apply));}));const values={text:'Original',format:{text:'Original',runs:[{start:0,end:8,flags:1}]}};const pending=f.send('sticky.content',{expectedRevision:1,values});values.text='Later';values.format.runs[0].flags=2;resume();assert.equal((await pending).ok,true);const content=f.rows.get(prefix+'/note-a').content;assert.equal(content.text,'Original');assert.equal(content.format.runs[0].flags,1);
});
test('other owner, reserved ID and lost account cannot use the write path',async()=>{
 const f=fixture({ready:true,mode:'remote-online'});assert.equal((await f.send('sticky.content',{ownerUid:'bob',expectedRevision:1,values:{text:'No'}})).ok,false);assert.equal((await f.send('sticky.content',{id:'__proto__',expectedRevision:1,values:{text:'No'}})).error,'invalid-id');assert.deepEqual(f.calls,[]);
 let resume;f.hold((path,apply)=>new Promise(resolve=>{resume=()=>resolve(f.commit(path,apply));}));const pending=f.send('sticky.content',{expectedRevision:1,values:{text:'No'}});f.retire();resume();assert.equal((await pending).ok,false);assert.equal(f.rows.get(prefix+'/note-a').content.text,'');assert.equal(f.watches[0].stops,1);assert.deepEqual(f.store.readSnapshot().notes,[]);assert.deepEqual(f.local,[]);
});
test('missing transaction API or explicit static read-only cannot become editable',async()=>{
 for(const options of [{noWriter:true},{readOnly:true}]){const f=fixture({...options,ready:true,mode:'remote-online'});assert.equal(f.store.readSnapshot().status,'ready');assert.equal(f.store.readSnapshot().readOnly,true);assert.equal((await f.send('sticky.create')).error,'write-not-available');assert.deepEqual(f.calls,[]);}
});
