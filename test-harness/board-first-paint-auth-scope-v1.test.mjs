import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const manifest=readFileSync(new URL('../release-manifest.js',import.meta.url),'utf8');
const bound=(uid='alice',roomId='room-a')=>({status:'bound',uid,roomId,displayName:'Alice',role:'editor',canWriteShared:true});
const guard='wb-first-paint-v304';
function fixture(values={}){
  const storage=new Map(Object.entries(values)),reads=[],classes=new Set(),events=new Map(),frames=[],timers=new Map(),styleNodes=new Set();
  const root={dataset:{},classList:{add:(...names)=>names.forEach(n=>classes.add(n)),remove:(...names)=>names.forEach(n=>classes.delete(n))}};
  const message={textContent:'initial'},retry={hidden:true,addEventListener(){}};
  const document={documentElement:root,head:{appendChild:node=>styleNodes.add(node)},createElement:()=>({remove(){styleNodes.delete(this);}}),querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},getElementById:id=>id==='wbBootMessage'?message:id==='wbBootRetry'?retry:null};
  let nextTimer=0;
  const window={addEventListener:(name,fn)=>{const list=events.get(name)||[];list.push(fn);events.set(name,list);},setTimeout:fn=>{const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)};
  const emit=name=>{for(const fn of events.get(name)||[])fn();};
  const flushFrames=()=>{while(frames.length)frames.shift()();};
  runInNewContext(manifest,{window,document,location:{search:'?room=room-a'},localStorage:{getItem(key){reads.push(key);return storage.get(key)??null;}},URLSearchParams,MutationObserver:class{observe(){} disconnect(){}},requestAnimationFrame:fn=>frames.push(fn)});
  return {api:window.WorkBoardStartup,root,reads,storage,classes,timers,frames,styleNodes,message,retry,emit,flushFrames};
}

test('login waiting does not read legacy preferences or start the board boot timeout',()=>{
  const f=fixture({'systemTaskUser':'Alice','workBoardDisplayV356:room-a:Alice':'modern'});
  assert.equal(f.api.readMode(),'classic');assert.deepEqual(f.reads,[]);assert.equal(f.timers.size,0);
  f.emit('workboard:assets-ready');f.emit('workboard:core-ready');f.flushFrames();
  assert.equal(f.classes.has(guard),true);assert.equal(f.frames.length,0);
});

test('authenticated display restoration is UID-scoped and cannot fall back to a display-name key',()=>{
  const f=fixture({'systemTaskUser':'Bob','workBoardDisplayV356:room-a:Bob':'modern','workBoardDisplayV356:auth-v1:room-a:alice':'journal'});
  f.api.prepare(bound());assert.equal(f.root.dataset.wbDisplay,'journal');
  assert.equal(f.api.storageKey(),'workBoardDisplayV356:auth-v1:room-a:alice');
  assert.deepEqual(f.reads,['workBoardDisplayV356:auth-v1:room-a:alice']);assert.equal(f.timers.size,1);
  f.storage.set('systemTaskUser','Someone else');assert.equal(f.api.readMode(),'journal');
  assert.throws(()=>f.api.prepare(bound('bob')),/already prepared/);
  assert.throws(()=>f.api.prepare(),/already prepared/);
  const missing=fixture({'systemTaskUser':'Alice','workBoardDisplayV356:room-a:Alice':'modern'});
  missing.api.prepare(bound());assert.equal(missing.root.dataset.wbDisplay,'classic');assert.deepEqual(missing.reads,['workBoardDisplayV356:auth-v1:room-a:alice']);
});

test('invalid authenticated scope blocks startup preparation',()=>{
  for(const scope of [null,{status:'forbidden'},bound('../other'),bound('alice','room/other')]){
    const f=fixture();assert.throws(()=>f.api.prepare(scope),/Invalid board display scope/);assert.deepEqual(f.reads,[]);assert.equal(f.timers.size,0);
  }
});

test('retirement before queued first paint prevents any late reveal and blocks preference access',()=>{
  const f=fixture();f.api.prepare(bound());f.emit('workboard:assets-ready');f.emit('workboard:core-ready');
  assert.ok(f.frames.length);f.api.retire();f.flushFrames();
  assert.equal(f.classes.has(guard),true);assert.equal(f.classes.has('wb-account-retired-v1'),true);assert.equal(f.styleNodes.size,1);assert.equal(f.timers.size,0);
  assert.equal(f.retry.hidden,false);assert.throws(()=>f.api.storageKey(),/retired/);assert.equal(f.api.readMode(),'classic');
  assert.throws(()=>f.api.prepare(bound('bob')),/retired/);
});

test('retirement after first paint reinstates the guard and does not expose the old board again',()=>{
  const f=fixture();f.api.prepare(bound());f.emit('workboard:assets-ready');f.emit('workboard:core-ready');f.flushFrames();
  assert.equal(f.classes.has(guard),false);assert.equal(f.styleNodes.size,0);
  f.api.retire();f.emit('workboard:display-ready');f.flushFrames();
  assert.equal(f.classes.has(guard),true);assert.equal(f.classes.has('wb-account-retired-v1'),true);assert.equal(f.styleNodes.size,1);assert.equal(f.root.dataset.firstPaintVersion,undefined);
});
