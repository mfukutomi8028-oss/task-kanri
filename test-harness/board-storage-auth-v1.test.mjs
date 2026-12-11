import test from 'node:test';
import assert from 'node:assert/strict';
import * as storageModule from '../board-storage-v1.mjs';
import {createAuthenticatedBoardStartupV1} from '../board-startup-v1.mjs';

function nativeStorage(entries={}){
  const values=new Map(Object.entries(entries)),calls=[];
  const storage={getItem(k){calls.push(['get',k]);return values.get(k)??null;},setItem(k,v){calls.push(['set',k]);values.set(k,String(v));},removeItem(k){calls.push(['remove',k]);values.delete(k);}};
  return {storage,values,calls};
}
const account=(uid='alice',roomId='room-a',displayName='Alice')=>Object.freeze({status:'bound',uid,roomId,displayName,role:'editor',canWriteShared:true});
function open(scope=account(),persistentStorage){
  let current=scope;
  assert.equal(typeof storageModule.createBoardStorageV1,'function');
  const cache=storageModule.createBoardStorageV1({scope,readScope:()=>current,persistentStorage});
  return {cache,changeScope:next=>{current=next;}};
}
const tasks='system-task-tasks:room-a',todos='system-task-todos:room-a',layout='system-task-layout:room-a';
const prefKey='board-private-v1:room-a:alice:pref:task-layout';

test('legacy entry preserves the native browser store without copying or clearing it',()=>{
  const f=nativeStorage({[tasks]:'legacy'});
  assert.equal(typeof storageModule.createBoardStorageV1,'function');
  const storage=storageModule.createBoardStorageV1({persistentStorage:f.storage});
  assert.equal(storage,f.storage);assert.deepEqual(f.calls,[]);
  assert.equal(storage.getItem(tasks),'legacy');
});

test('approved scope exposes only its fixed identity and fresh document data, shared by consumers',()=>{
  const f=nativeStorage({[tasks]:'old tasks',[todos]:'old private todos',systemTaskUser:'Bob',systemTaskRoomId:'other-room'});
  const {cache}=open(account(),f.storage);
  assert.equal(cache.getItem('systemTaskUser'),'Alice');assert.equal(cache.getItem('systemTaskRoomId'),'room-a');
  assert.equal(cache.getItem(tasks),null);assert.equal(cache.getItem(todos),null);
  cache.setItem(tasks,JSON.stringify([{id:'t1',title:'Fresh'}]));cache.setItem(todos,'Fresh own ToDo');
  assert.deepEqual(JSON.parse(cache.getItem(tasks)),[{id:'t1',title:'Fresh'}]);assert.equal(cache.getItem(todos),'Fresh own ToDo');
  assert.throws(()=>cache.setItem('systemTaskUser','Bob'),/fixed/);assert.throws(()=>cache.setItem('systemTaskRoomId','other-room'),/fixed/);assert.throws(()=>cache.removeItem('systemTaskUser'),/fixed/);
  cache.setItem('systemTaskUser','Alice');assert.equal(cache.getItem('systemTaskUser'),'Alice');
  assert.deepEqual(f.calls,[]);assert.equal(f.values.get(todos),'old private todos');
});

test('only validated presentation preferences survive reload under the same UID and room',()=>{
  const f=nativeStorage({[layout]:'timeline',[prefKey]:'list'}),a=open(account(),f.storage).cache;
  assert.equal(a.getItem(layout),'list');a.setItem(layout,'board');
  assert.equal(f.values.get(prefKey),'board');assert.equal(f.values.get(layout),'timeline');
  a.setItem(tasks,'Synthetic sensitive data');a.setItem('arbitrary-key','not a preference');
  assert.throws(()=>a.setItem(layout,'record body'),/Invalid board preference/);
  assert.equal(f.values.has(tasks),false);assert.equal(f.values.has('arbitrary-key'),false);
  const renamed=open(account('alice','room-a','Renamed'),f.storage).cache;
  assert.equal(renamed.getItem(layout),'board');assert.equal(renamed.getItem(tasks),null);
  const b=open(account('bob','room-a','Alice'),f.storage).cache;
  assert.equal(b.getItem(layout),null);assert.equal(b.getItem(tasks),null);
  const other=open(account('alice','room-b'),f.storage).cache;
  assert.equal(other.getItem('system-task-layout:room-b'),null);
  a.removeItem(layout);assert.equal(a.getItem(layout),null);assert.equal(f.values.has(prefKey),false);
});

test('authority loss invalidates captured caches and permanently rejects late writes',()=>{
  const scope=account(),f=nativeStorage(),a=open(scope,f.storage);
  a.cache.setItem(todos,'Synthetic private');a.cache.setItem(layout,'list');
  a.changeScope(null);assert.equal(a.cache.readScope(),null);assert.equal(a.cache.getItem(todos),null);assert.equal(a.cache.getItem('systemTaskUser'),null);
  assert.throws(()=>a.cache.setItem(todos,'late'),/retired/);
  a.changeScope(scope);assert.equal(a.cache.readScope(),null);assert.equal(a.cache.getItem(todos),null);
  assert.equal(f.values.get(prefKey),'list');
  const b=open(account('bob'),f.storage).cache;b.setItem(todos,'Bob only');b.retire();
  assert.equal(b.getItem(todos),null);assert.throws(()=>b.removeItem(layout),/retired/);
});

test('restricted browser storage does not trigger legacy fallback or lose the active preference',()=>{
  const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
  const {cache}=open(account(),blocked);assert.equal(cache.getItem(layout),null);
  cache.setItem(layout,'list');assert.equal(cache.getItem(layout),'list');cache.removeItem(layout);assert.equal(cache.getItem(layout),null);
  assert.equal(cache.getItem(tasks),null);
});

test('an explicit invalid or noncurrent formal scope cannot construct a legacy cache',()=>{
  const f=nativeStorage({[tasks]:'old'});
  for(const scope of [null,{status:'signed-out'},account('../other'),account('alice','room/other'),account('alice','room-a','Alice Long Name')]){
    assert.throws(()=>open(scope,f.storage),/Invalid board account scope/);
  }
  assert.throws(()=>storageModule.createBoardStorageV1({scope:account(),readScope:()=>null,persistentStorage:f.storage}),/Invalid board account scope/);
  assert.deepEqual(f.calls,[]);
});

test('actual authenticated startup supplies one cache to prepare and both loaders, then clears it before retirement',async()=>{
  const app={},auth={app,currentUser:null,async authStateReady(){}},database={app};let change,member,cache;
  const f=nativeStorage({[todos]:'legacy'}),calls=[];
  const authSdk={browserLocalPersistence:{},browserSessionPersistence:{},async setPersistence(){},async signInWithEmailAndPassword(){},async signOut(){},async sendPasswordResetEmail(){},onIdTokenChanged(a,next){change=next;return()=>{};},async getIdTokenResult(u){return{signInProvider:'password',claims:{sub:u.uid,email_verified:true}};}};
  const databaseSdk={ref(db,path){assert.equal(path,'boardAccessV1/room-a/alice');return path;},onValue(path,next){member=next;return()=>{};}};
  const gate=createAuthenticatedBoardStartupV1({auth,database,authSdk,databaseSdk,roomId:'room-a',persistentStorage:f.storage,onState(){},
    prepare(scope,store){cache=store;assert.equal(store.readScope(),scope);assert.equal(store.getItem(todos),null);store.setItem(todos,'Alice only');calls.push('prepare');},
    startAssets(scope,store){assert.equal(store,cache);assert.equal(store.getItem(todos),'Alice only');calls.push('assets');},
    loadCore(scope,store){assert.equal(store,cache);calls.push('core');},
    onRetire(reason){assert.equal(reason,'forbidden');assert.equal(cache.getItem(todos),null);assert.throws(()=>cache.setItem(todos,'late'),/retired/);calls.push('retire');}
  });
  assert.equal(cache,undefined);const user={uid:'alice',isAnonymous:false};auth.currentUser=user;change(user);await new Promise(r=>setImmediate(r));
  member({val:()=>({approved:true,role:'editor',displayName:'Alice'})});await new Promise(r=>setImmediate(r));
  assert.deepEqual(calls,['prepare','assets','core']);assert.deepEqual(f.calls,[]);
  member({val:()=>({approved:false,role:'editor',displayName:'Alice'})});assert.deepEqual(calls,['prepare','assets','core','retire']);assert.equal(gate.readScope(),null);
});

// Execute the actual existing presentation script, not a second sort model.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
test('existing sort control restores and saves only the approved account preference',()=>{
  const f=nativeStorage({'work-board-base-sort:room-a':'due','board-private-v1:room-a:alice:pref:base-sort':'priority'});
  const scope=account(),cache=open(scope,f.storage).cache,events=[];
  const select={value:'smart',addEventListener(name,fn){assert.equal(name,'input');events.push(fn);},dispatchEvent(e){assert.equal(e.type,'input');events.forEach(fn=>fn(e));}};
  const code=readFileSync(new URL('../saved-views-v148.js',import.meta.url),'utf8');
  const doc={readyState:'complete',getElementById(id){assert.equal(id,'sortSelect');return select;}};
  runInNewContext(code,{window:{WorkBoardWorkflowV148:{ROOM_ID:'room-a'},WorkBoardStorageV1:cache},document:doc,localStorage:f.storage,Event});
  assert.equal(select.value,'priority');select.value='updated';select.dispatchEvent(new Event('input'));
  assert.equal(f.values.get('board-private-v1:room-a:alice:pref:base-sort'),'updated');
  assert.equal(f.values.get('work-board-base-sort:room-a'),'due');
  assert.ok(f.calls.every(([,key])=>key==='board-private-v1:room-a:alice:pref:base-sort'));
});
