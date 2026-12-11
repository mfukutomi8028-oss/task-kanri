import test from 'node:test';
import assert from 'node:assert/strict';
import * as entry from '../board-startup-v1.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function make(actions){
  assert.equal(typeof entry.createBoardStartupV1,'function');
  return entry.createBoardStartupV1(actions);
}

test('constructing the entry does not read preferences or start protected modules',()=>{
  const calls=[];
  const start=make({prepare(){calls.push('prepare');},startAssets(){calls.push('assets');},loadCore(){calls.push('core');}});
  assert.equal(typeof start,'function');
  assert.deepEqual(calls,[]);
});

test('explicit start prepares once and starts the original assets and core concurrently',async()=>{
  const calls=[];let releaseAssets,releaseCore;
  const start=make({prepare(){calls.push('prepare');},startAssets(){calls.push('assets');return new Promise(r=>{releaseAssets=r;});},loadCore(){calls.push('core');return new Promise(r=>{releaseCore=r;});}});
  const first=start(),second=start();assert.equal(first,second);
  let settled=false;first.then(()=>{settled=true;});
  await tick();assert.deepEqual(calls,['prepare','assets','core']);assert.equal(settled,false);
  releaseCore();await tick();assert.equal(settled,false);
  releaseAssets();await first;assert.equal(settled,true);assert.equal(start(),first);
  assert.deepEqual(calls,['prepare','assets','core']);
});

test('preparation failure blocks both launch paths and cannot be silently retried',async()=>{
  const calls=[];
  const start=make({prepare(){calls.push('prepare');throw Error('scope unavailable');},startAssets(){calls.push('assets');},loadCore(){calls.push('core');}});
  const first=start();await assert.rejects(first,/scope unavailable/);assert.equal(start(),first);
  assert.deepEqual(calls,['prepare']);
});

test('a failed module launch is reported without a second module execution',async()=>{
  const calls=[];
  const start=make({prepare(){calls.push('prepare');},startAssets(){calls.push('assets');return Promise.reject(Error('asset failure'));},loadCore(){calls.push('core');return Promise.resolve();}});
  const first=start();await assert.rejects(first,/asset failure/);assert.equal(start(),first);
  assert.deepEqual(calls,['prepare','assets','core']);
});
