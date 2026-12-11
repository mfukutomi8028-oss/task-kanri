import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createBoardPersonalStickyStore} from '../personal-sticky-store-v659.js';
import {newSticky} from '../personal-sticky-core-v659.js';
const room='room-a',uid='demo';
const scope=Object.freeze({status:'bound',roomId:room,uid,displayName:'Demo',role:'editor'});
const appSource=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const viewSource=readFileSync(new URL('../origin-personal-sticky-v659.js',import.meta.url),'utf8');
const slice=(source,start,end)=>{const i=source.indexOf(start),j=source.indexOf(end,i+start.length);assert.ok(i>=0);return source.slice(i,j<0?undefined:j);};
const owner=slice(appSource,'// The board user selection is not an authentication identity.','const elements = {');
const cardBody=slice(viewSource,"      const body=createElement('div','sticky-origin-note-body');","      const colors=createElement('div','sticky-origin-palette');");
function fixture({formal=true,mode='remote-loading'}={}){
 let current=scope;const listeners=[],writes=[],transactions=[];
 const local={getItem:key=>{writes.push(['get',key]);return null;},setItem:(...args)=>writes.push(['set',...args])};
 const boardStorage={readScope:()=>current};const window=new EventTarget();window.localStorage=local;
 const sdk={ref:(_db,path)=>path,onValue(path,receive,failed){const entry={path,receive,failed,stops:0};listeners.push(entry);return()=>entry.stops++;},async runTransaction(path,apply){transactions.push(path);return {committed:true,snapshot:{val:()=>apply(null)}};}};
 const state={connectionMode:mode,db:{},dbApi:sdk,collectionState:{formalWrites:'blocked'}};
 const context=vm.createContext({window,ROOM_ID:room,accountScope:formal?scope:null,boardStorage,state,createBoardPersonalStickyStore,getCurrentUser:()=> 'Demo'});
 vm.runInContext(owner+'\nthis.sync=syncPersonalStickyContextV659;',context);
 const store=window.WorkBoardPersonalStickyStoreV659;context.sync();
 const note=newSticky({id:'note1',ownerUid:formal?uid:'u_44656d6f',roomId:room,now:1000}).note;note.content.text='Synthetic note';
 return {store,listeners,writes,transactions,window,state,note,sync:()=>context.sync(),emit:(s,value)=>s.receive({val:()=>structuredClone(value)}),invalidate:()=>{current=null;window.dispatchEvent(new Event('workboard:account-retired'));}};
}
test('approved formal board can load own notes while global writes remain blocked',()=>{
 const f=fixture();assert.deepEqual(f.listeners.map(x=>x.path),['boardPrivateV1/room-a/demo/stickyNotes']);f.emit(f.listeners[0],{note1:f.note});
 const s=f.store.readSnapshot();assert.equal(s.status,'ready');assert.equal(s.readOnly,true);assert.equal(s.notes[0].content.text,'Synthetic note');assert.deepEqual(f.transactions,[]);
});
test('loading to online transition keeps the existing read subscription and notes',()=>{
 const f=fixture();assert.equal(f.listeners.length,1);f.emit(f.listeners[0],{note1:f.note});
 f.state.connectionMode='remote-online';f.sync();f.sync();assert.equal(f.listeners.length,1);assert.equal(f.listeners[0].stops,0);assert.equal(f.store.readSnapshot().notes.length,1);assert.equal(f.store.readSnapshot().readOnly,true);
});
test('formal read-only owner rejects every mutation before any transaction or note changes',async()=>{
 const f=fixture({mode:'remote-online'});assert.equal(f.listeners.length,1);f.emit(f.listeners[0],{note1:f.note});
 for(const type of ['sticky.create','sticky.delete','sticky.content','sticky.appearance','sticky.layout','sticky.mobile','sticky.mobileMove']){
  const result=await f.store.dispatch({type,id:'note1',ownerUid:uid,ownerRoom:room,expectedRevision:1,values:{color:'mint'}});assert.equal(result.ok,false);assert.equal(result.error,'write-not-available');
 }
 assert.deepEqual(f.transactions,[]);assert.equal(f.store.readSnapshot().notes[0].content.text,'Synthetic note');
});
test('degraded connection and retirement drop the read-only snapshot instead of using legacy local records',()=>{
 const f=fixture();assert.equal(f.listeners.length,1);f.emit(f.listeners[0],{note1:f.note});const old=f.listeners[0];f.state.connectionMode='remote-degraded';f.sync();assert.equal(old.stops,1);assert.equal(f.store.readSnapshot().notes.length,0);f.emit(old,{note1:f.note});assert.equal(f.store.readSnapshot().notes.length,0);
 f.state.connectionMode='local-only';f.sync();assert.equal(f.store.readSnapshot().notes.length,0);assert.deepEqual(f.writes,[]);f.invalidate();f.state.connectionMode='remote-online';f.sync();assert.equal(f.listeners.length,1);
});
test('a read-only card renders existing formatted content without creating an editor or draft callback',()=>{
 const calls=[],elements=[];function createElement(tag,cls){const e={tag,cls,dataset:{},attrs:{},children:[],append(...x){this.children.push(...x);},setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k]??null;}};elements.push(e);return e;}
 const draft={text:'Synthetic formatted note',format:{text:'Synthetic formatted note',runs:[]},session:{revision:1}};
 const context=vm.createContext({readOnly:true,createElement,textarea:createElement('textarea',''),draft,note:{id:'note1'},noteEditor:{attach(){calls.push('attach');return {};},renderInto(target,text,format){calls.push(['render',text,format]);target.textContent=text;}},boardEditors:new WeakMap(),card:{},disposed:false,schedule(){calls.push('schedule');}});
 vm.runInContext(cardBody+'\nthis.body=body;',context);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'render');assert.equal(calls[0][1],draft.text);assert.equal(context.body.children.length,1);assert.equal(context.body.children[0].textContent,draft.text);assert.equal(context.body.children[0].attrs['aria-readonly'],'true');
});
test('read-only note keeps fold available and disables all editing controls',()=>{
 const tail=slice(viewSource,'      // Resize handle occupies its own footer grid cell;', '      return card;');
 const names=['grip','front','back','focus','fold','colorToggle','remove','pageMove','resize'];
 const controls=Object.fromEntries(names.map(name=>[name,{disabled:false}]));
 const mobileActions={querySelectorAll:()=>[{disabled:false},{disabled:false}]},colors={querySelectorAll:()=>[{disabled:false}]};
 const mobile=mobileActions.querySelectorAll(),swatches=colors.querySelectorAll();mobileActions.querySelectorAll=()=>mobile;colors.querySelectorAll=()=>swatches;
 const context=vm.createContext({...controls,readOnly:true,mobileActions,colors,spacer:{},textarea:{value:'Synthetic'},createElement:()=>({}),foot:{append(){}},card:{append(){}},top:{},body:{},feedback:{}});
 vm.runInContext(tail,context);
 for(const name of names.filter(name=>name!=='fold'))assert.equal(controls[name].disabled,true,name);
 assert.equal(controls.fold.disabled,false);assert.ok([...mobile,...swatches].every(control=>control.disabled));
});
