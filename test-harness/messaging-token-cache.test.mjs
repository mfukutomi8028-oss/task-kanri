import test from 'node:test';
import assert from 'node:assert/strict';
import {createCachedTokenVerifier,TOKEN_CACHE_MS,TOKEN_CACHE_MAX} from '../security/messaging-token-cache.mjs';

function fixture(){
  let clock=1_000_000;const calls=[];const outcomes=new Map();
  const auth={async verifyIdToken(token,checkRevoked){calls.push([token,checkRevoked]);const o=outcomes.get(token);if(o instanceof Error)throw o;return o??{uid:'u-'+token,exp:Math.floor(clock/1000)+3600};}};
  return {calls,outcomes,auth,now:()=>clock,advance:ms=>{clock+=ms;},verifier:null};
}

test('a verified token is reused within the cache window and verified again after it', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  assert.equal((await v.verifyIdToken('a',true)).uid,'u-a');
  assert.equal((await v.verifyIdToken('a',true)).uid,'u-a');
  assert.equal(f.calls.length,1);
  f.advance(TOKEN_CACHE_MS-1);await v.verifyIdToken('a',true);assert.equal(f.calls.length,1);
  f.advance(1);await v.verifyIdToken('a',true);assert.equal(f.calls.length,2);
});

test('the cache never outlives the token expiry', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  f.outcomes.set('short',{uid:'u',exp:Math.floor(f.now()/1000)+10});
  await v.verifyIdToken('short',true);f.advance(9_000);await v.verifyIdToken('short',true);assert.equal(f.calls.length,1);
  f.advance(1_000);await v.verifyIdToken('short',true);assert.equal(f.calls.length,2);
});

test('failures and results without an expiry are never cached', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  f.outcomes.set('bad',new Error('revoked'));
  await assert.rejects(v.verifyIdToken('bad',true));await assert.rejects(v.verifyIdToken('bad',true));
  assert.equal(f.calls.length,2);
  f.outcomes.set('noexp',{uid:'u'});
  await v.verifyIdToken('noexp',true);await v.verifyIdToken('noexp',true);assert.equal(f.calls.length,4);
  // A token that later fails is verified again once its success expired.
  f.outcomes.delete('bad');assert.equal((await v.verifyIdToken('bad',true)).uid,'u-bad');
});

test('concurrent checks of one token share one verification; tokens and revocation modes are separate', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  const [x,y]=await Promise.all([v.verifyIdToken('a',true),v.verifyIdToken('a',true)]);
  assert.equal(x,y);assert.equal(f.calls.length,1);
  await v.verifyIdToken('b',true);await v.verifyIdToken('a',false);
  assert.deepEqual(f.calls,[['a',true],['b',true],['a',false]]);
});

test('the cache is bounded and evicts the oldest entry', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  for(let i=0;i<=TOKEN_CACHE_MAX;i++)await v.verifyIdToken('t'+i,true);
  assert.equal(f.calls.length,TOKEN_CACHE_MAX+1);
  await v.verifyIdToken('t'+TOKEN_CACHE_MAX,true);assert.equal(f.calls.length,TOKEN_CACHE_MAX+1);
  await v.verifyIdToken('t0',true);assert.equal(f.calls.length,TOKEN_CACHE_MAX+2);
});

test('an adapter without verifyIdToken is rejected', ()=>{
  assert.throws(()=>createCachedTokenVerifier({}),TypeError);
});

test('a concurrent rejection is shared once and then forgotten; a synchronous throw is a rejection', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  f.outcomes.set('bad',new Error('revoked'));
  const results=await Promise.allSettled([v.verifyIdToken('bad',true),v.verifyIdToken('bad',true)]);
  assert.deepEqual(results.map(r=>r.status),['rejected','rejected']);assert.equal(f.calls.length,1);
  await assert.rejects(v.verifyIdToken('bad',true));assert.equal(f.calls.length,2);
  const sync=createCachedTokenVerifier({verifyIdToken(){throw new Error('sync');}},f.now);
  await assert.rejects(sync.verifyIdToken('x',true),/sync/);
});

test('an already expired token is verified again on every call, and cached results are frozen', async()=>{
  const f=fixture(),v=createCachedTokenVerifier(f.auth,f.now);
  f.outcomes.set('old',{uid:'u',exp:Math.floor(f.now()/1000)-1});
  await v.verifyIdToken('old',true);await v.verifyIdToken('old',true);assert.equal(f.calls.length,2);
  const identity=await v.verifyIdToken('a',true);assert.ok(Object.isFrozen(identity));
});

test('an in-flight entry evicted by the bound is not reinstated or removed by its late result', async()=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});let clock=0,calls=0;
  const v=createCachedTokenVerifier({async verifyIdToken(token){calls++;if(token==='slow')return pending;return {uid:'u',exp:3600};}},()=>clock);
  const slow=v.verifyIdToken('slow',true);
  for(let i=0;i<TOKEN_CACHE_MAX;i++)await v.verifyIdToken('t'+i,true);
  release({uid:'s',exp:3600});assert.equal((await slow).uid,'s');
  await v.verifyIdToken('slow',true);assert.equal(calls,TOKEN_CACHE_MAX+2);
  await v.verifyIdToken('t'+(TOKEN_CACHE_MAX-1),true);assert.equal(calls,TOKEN_CACHE_MAX+2);
});
