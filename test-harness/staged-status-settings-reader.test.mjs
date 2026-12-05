import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('./staged-auth-ui-v580/formal-status-settings-reader.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('formal-status-settings-reader.mjs'))return {};throw e;});
const done='\u5b8c\u4e86';
const alice={status:'bound',uid:'alice'},bob={status:'bound',uid:'bob'};
const ok=(...statuses)=>({status:'ok',settings:{statuses}});
function fixture(){
  assert.equal(typeof api.createFormalStatusSettingsReader,'function','missing status settings reader');
  let scope=alice,reply=ok('Waiting A',done),pending=null,fail=false;
  const updates=[],reads=[];
  const reader=api.createFormalStatusSettingsReader({publish:state=>updates.push(state),readStatusSettings:async(s,current)=>{
    reads.push(s.uid);assert.equal(current(),true);const result=structuredClone(reply);const held=pending;if(held)await held.promise;if(fail)throw Error('private backend error');return result;
  }});
  const load=()=>{const captured=scope;return reader.load(captured,()=>scope===captured);};
  return {updates,reads,load,last:()=>updates.at(-1),reply:value=>{reply=value;},switch:s=>{reader.clear();scope=s;},clear:()=>reader.clear(),invalidate:()=>{scope={status:'locked'};},fail:()=>{fail=true;},pause:()=>{let release;const promise=new Promise(r=>release=r);pending={promise,release};return ()=>{pending=null;release();};}};
}
test('own status settings retain order and clear previous values during a new read',async()=>{
  const f=fixture();f.reply(ok('<b>Waiting</b>','Review',done));await f.load();
  assert.deepEqual(f.updates,[{status:'loading'},{status:'ready',statuses:['<b>Waiting</b>','Review',done]}]);
  assert.deepEqual(f.reads,['alice']);
  f.reply(ok('New status',done));await f.load();assert.deepEqual(f.updates.slice(-2),[{status:'loading'},{status:'ready',statuses:['New status',done]}]);
});
test('missing list, malformed result and backend failure stay distinct',async()=>{
  const f=fixture();f.reply({status:'ok',settings:null});await f.load();assert.deepEqual(f.last(),{status:'missing'});
  for(const bad of [null,{status:'forbidden'},{status:'ok',settings:{statuses:['Missing complete']}},ok(done,done),{status:'ok',settings:{statuses:[done],ownerUid:'bob'}},{...ok(done),private:'secret'}]){
    f.reply(bad);await f.load();assert.deepEqual(f.last(),{status:'unavailable'});
  }
  f.reply(ok(done));f.fail();await f.load();assert.deepEqual(f.last(),{status:'unavailable'});
});
test('account switch drops late prior account response',async()=>{
  const f=fixture();const release=f.pause(),old=f.load();f.switch(bob);assert.deepEqual(f.last(),{status:'hidden'});f.reply(ok('Waiting B',done));release();await f.load();await old;
  assert.deepEqual(f.last(),{status:'ready',statuses:['Waiting B',done]});assert.equal(f.updates.some(s=>s.status==='ready'&&s.statuses.includes('Waiting A')),false);assert.deepEqual(f.reads,['alice','bob']);
});
test('lock invalidates pending response and leaves no previous list',async()=>{
  const f=fixture();await f.load();const release=f.pause(),old=f.load();f.switch({status:'locked'});release();await old;assert.deepEqual(f.last(),{status:'hidden'});await f.load();assert.equal(f.reads.length,2);assert.deepEqual(f.last(),{status:'hidden'});
});
test('manual overlapping reloads only publish the newest response',async()=>{
  const f=fixture();const release=f.pause(),old=f.load();f.reply(ok('New status',done));release();const fresh=f.load();await Promise.all([old,fresh]);assert.deepEqual(f.last(),{status:'ready',statuses:['New status',done]});assert.equal(f.updates.some(s=>s.status==='ready'&&s.statuses.includes('Waiting A')),false);
});
test('invalidated caller scope prevents dispatch and late publication even without clear',async()=>{
  const f=fixture();const release=f.pause(),old=f.load();f.invalidate();release();await old;assert.deepEqual(f.last(),{status:'loading'});await f.load();assert.deepEqual(f.last(),{status:'hidden'});assert.equal(f.reads.length,1);
});
test('reader without optional transport remains hidden',async()=>{
  assert.equal(typeof api.createFormalStatusSettingsReader,'function','missing status settings reader');const updates=[];const reader=api.createFormalStatusSettingsReader({publish:s=>updates.push(s)});await reader.load(alice,()=>true);assert.deepEqual(updates,[{status:'hidden'}]);
});
