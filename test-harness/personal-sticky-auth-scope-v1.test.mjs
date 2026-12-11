import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardPersonalStickyStore,userKeyFromDisplayName} from '../personal-sticky-store-v659.js';
import {newSticky} from '../personal-sticky-core-v659.js';

const roomId='room-a';
const account=(uid='alice',extra={})=>({status:'bound',uid,roomId,displayName:'Alice',role:'editor',canWriteShared:true,...extra});
const makeNote=(uid,id='note-a')=>newSticky({id,ownerUid:uid,roomId,now:1}).note;
function fixture(scope=account()){
  const paths=[],watches=[],transactions=[],storageCalls=[],local=new Map(),db={name:'synthetic'};
  const rows=new Map();
  const storage={getItem(k){storageCalls.push(['get',k]);return local.get(k)??null;},setItem(k,v){storageCalls.push(['set',k]);local.set(k,String(v));}};
  const sdk={ref(database,path){assert.equal(database,db);paths.push(path);return path;},
    onValue(path,next,error){const watch={path,stopped:false,emit(value){next({val:()=>value});},error};watches.push(watch);return()=>{watch.stopped=true;};},
    async runTransaction(path,mutate,options){transactions.push(path);assert.deepEqual(options,{applyLocally:false});const next=mutate(rows.get(path)??null);if(next===undefined)return {committed:false};if(next===null)rows.delete(path);else rows.set(path,next);return {committed:true,snapshot:{val:()=>next}};}};
  const store=createBoardPersonalStickyStore({roomId,storage,accountScope:scope});
  const context=(extra={})=>({accountScope:scope,user:'Alice',mode:'remote-online',database:db,firebase:sdk,...extra});
  return {store,context,paths,watches,transactions,storageCalls,local,rows,sdk};
}
function ownCommand(type,uid,extra={}){return {type,ownerUid:uid,ownerRoom:roomId,...extra};}

test('authenticated sticky operations use only the verified UID branch, not the selected display name',async()=>{
  const f=fixture(),prefix='boardPrivateV1/room-a/alice/stickyNotes';
  f.store.setContext(f.context({user:'Bob'}));
  assert.deepEqual(f.paths,[prefix]);assert.equal(f.watches.length,1);
  const own=makeNote('alice'),other=makeNote('bob','note-b'),legacy=makeNote(userKeyFromDisplayName('Alice'),'note-c');
  f.watches[0].emit({'note-a':own,'note-b':other,'note-c':legacy});
  assert.equal(f.store.readSnapshot().ownerUid,'alice');assert.equal(f.store.readSnapshot().identityMode,'authenticated');
  assert.deepEqual(f.store.readSnapshot().notes,[own]);
  const count=f.watches.length;
  f.store.setContext(f.context({user:'Carol',accountScope:account()}));
  assert.equal(f.watches.length,count);
  f.rows.set(prefix+'/note-a',own);
  const edited=await f.store.dispatch(ownCommand('sticky.content','alice',{id:'note-a',expectedRevision:1,values:{text:'Important',format:{text:'Important',runs:[{start:0,end:9,flags:1}]}}}));
  assert.equal(edited.ok,true);assert.equal(edited.note.content.text,'Important');assert.equal(edited.note.content.revision,2);
  assert.deepEqual(edited.note.content.format,{revision:2,runs:[{start:0,end:9,flags:1}]});
  assert.deepEqual(edited.note.appearance,own.appearance);
  const created=await f.store.dispatch(ownCommand('sticky.create','alice',{page:2}));
  assert.equal(created.ok,true);assert.equal(created.note.ownerUid,'alice');assert.equal(created.note.layout.page,2);
  assert.deepEqual(f.transactions,[prefix+'/note-a',prefix+'/'+created.id]);
  assert.deepEqual(f.storageCalls,[]);
  assert.equal((await f.store.dispatch(ownCommand('sticky.content','bob',{id:'note-a',expectedRevision:2,values:{text:'No'}}))).ok,false);
  f.store.destroy();
});

test('formal mode does not expose legacy local notes even if a Firebase UID equals a legacy user key',async()=>{
  const uid=userKeyFromDisplayName('Alice'),f=fixture(account(uid));
  const localKey='system-task-sticky-v659:'+roomId+':'+uid;
  f.local.set(localKey,JSON.stringify({'note-a':makeNote(uid)}));
  f.local.set('system-task-origin-memo-v660:'+roomId+':'+uid,'personal');
  f.local.set('system-task-origin-fold-v663:'+roomId+':'+uid,JSON.stringify(['old-note']));
  f.local.set('originStickyPageV660:'+roomId+':'+uid,'5');
  f.store.setContext(f.context({mode:'local-only'}));
  assert.equal(f.store.readSnapshot().status,'locked');assert.deepEqual(f.store.readSnapshot().notes,[]);
  assert.deepEqual(f.storageCalls,[]);assert.deepEqual(f.paths,[]);
  assert.equal((await f.store.dispatch(ownCommand('sticky.create',uid))).ok,false);
  assert.equal(f.store.saveMemoChoice('Alice','personal'),false);
  f.store.setContext(f.context());f.watches[0].emit({});
  assert.equal(f.store.readMemoChoice('Alice'),'business');assert.deepEqual(f.store.readCollapsedNotes(),[]);
  assert.equal(f.store.readActivePage(),1);assert.equal(f.store.saveActivePage(3),true);assert.equal(f.store.readActivePage(),3);
  assert.equal(f.store.saveMemoChoice('Bob','personal'),true);assert.equal(f.store.saveCollapsedNotes(['new-note']),true);
  assert.equal(f.store.readMemoChoice('Alice'),'personal');assert.deepEqual(f.store.readCollapsedNotes(),['new-note']);
  assert.ok(f.storageCalls.every(([,key])=>key.startsWith('board-private-v1:'+roomId+':'+uid+':')));
  assert.equal(f.local.get(localKey),JSON.stringify({'note-a':makeNote(uid)}));
  f.store.destroy();
});

test('revocation, missing scope or a different UID lock the same store and discard stale reads and writes',async()=>{
  const f=fixture();f.store.setContext(f.context());const watch=f.watches[0],own=makeNote('alice');watch.emit({'note-a':own});
  let finish;
  f.sdk.runTransaction=async(path,mutate)=>new Promise(resolve=>{finish=()=>{const value=mutate(own);resolve({committed:value!==undefined,snapshot:{val:()=>value}});};});
  const pending=f.store.dispatch(ownCommand('sticky.content','alice',{id:'note-a',expectedRevision:1,values:{text:'No stale save'}}));
  f.store.setContext(f.context({accountScope:{status:'forbidden'}}));
  assert.equal(watch.stopped,true);assert.equal(f.store.readSnapshot().status,'locked');assert.deepEqual(f.store.readSnapshot().notes,[]);
  watch.emit({'note-a':own});finish();assert.equal((await pending).ok,false);
  for(const next of [undefined,account('bob'),account('alice',{roomId:'other-room'})]){
    f.store.setContext(f.context({accountScope:next}));assert.equal(f.store.readSnapshot().status,'locked');
    assert.deepEqual(f.store.readSnapshot().notes,[]);assert.equal((await f.store.dispatch(ownCommand('sticky.create','alice'))).ok,false);
  }
  assert.equal(f.watches.length,1);assert.equal(f.store.saveCollapsedNotes(['note-a']),false);
  f.store.destroy();
});

test('explicit invalid authenticated scope cannot fall back to legacy selection',()=>{
  for(const scope of [null,{status:'signed-out'},account('../bob'),account('__proto__'),account('alice',{roomId:'other-room'}),account('alice',{role:'unknown'})]){
    assert.throws(()=>createBoardPersonalStickyStore({roomId,accountScope:scope}),/Invalid authenticated sticky scope/);
  }
});

test('a denied authenticated subscription clears the owner and cannot accept delayed snapshots',async()=>{
  const f=fixture();f.store.setContext(f.context());const watch=f.watches[0],own=makeNote('alice');
  watch.emit({'note-a':own});watch.error(new Error('permission-denied'));
  assert.equal(watch.stopped,true);assert.equal(f.store.readSnapshot().status,'error');
  assert.equal(f.store.readSnapshot().ownerUid,'');assert.deepEqual(f.store.readSnapshot().notes,[]);
  watch.emit({'note-a':own});assert.deepEqual(f.store.readSnapshot().notes,[]);
  assert.equal(f.store.saveMemoChoice('Alice','personal'),false);
  assert.equal((await f.store.dispatch(ownCommand('sticky.create','alice'))).ok,false);
  f.store.setContext(f.context());assert.equal(f.watches.length,1);
  f.store.destroy();
});
