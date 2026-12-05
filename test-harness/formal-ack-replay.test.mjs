import test from 'node:test';
import assert from 'node:assert/strict';
const loaded=await import('./staged-auth-ui-v580/formal-ack-replay.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('formal-ack-replay.mjs'))return {};throw error;});
const command={kind:'move',requestId:'synthetic-op',noteId:'note-a',direction:'up',expectedRevision:4};
const ack={status:'applied',noteId:'note-a'};
function fixture(phases=['uncertain','confirmed']){
 const calls=[];let i=0,attempts=0;
 const options={command:structuredClone(command),ack:structuredClone(ack),waitPhase:async()=>phases[i++],retry:async()=>{attempts++;calls.push('retry');return {command:structuredClone(command),code:200,answer:{...ack,status:'already-applied'}};},assertUnchanged:async()=>{calls.push('readback');}};
 return {options,calls,count:()=>attempts};
}
const settle=async options=>{assert.equal(typeof loaded.settleFormalAckReplay,'function','missing exact replay verifier');return loaded.settleFormalAckReplay(options);};
test('confirmed editor never resends a command',async()=>{
 const f=fixture(['confirmed']);assert.equal(await settle(f.options),0);assert.deepEqual(f.calls,[]);
});
test('uncertain editor replays once with exact historical ACK and durable readback',async()=>{
 const f=fixture();assert.equal(await settle(f.options),1);assert.deepEqual(f.calls,['retry','readback']);
});
test('a second interrupted ACK may be confirmed with one additional exact replay',async()=>{
 const f=fixture(['uncertain','uncertain','confirmed']);assert.equal(await settle(f.options),2);assert.deepEqual(f.calls,['retry','readback','retry','readback']);
});
test('persistent uncertainty stops after two verified historical replays',async()=>{
 const f=fixture(['uncertain','uncertain','uncertain']);await assert.rejects(settle(f.options),/replay limit/);assert.equal(f.count(),2);
});
test('unreviewed phase or unconfirmed original ACK cannot authorize a retry',async()=>{
 for(const phase of ['locked','editor-open','conflict',undefined]){const f=fixture([phase]);await assert.rejects(settle(f.options),/unexpected editor phase/);assert.equal(f.count(),0);}
 const f=fixture();f.options.ack={status:'indeterminate'};await assert.rejects(settle(f.options),/initial ACK/);assert.equal(f.count(),0);
});
test('new command, changed fields, fresh commit, wrong revision or HTTP denial must fail',async()=>{
 assert.equal(typeof loaded.settleFormalAckReplay,'function','missing exact replay verifier');
 for(const patch of [{command:{...command,requestId:'different'}},{command:{...command,direction:'down'}},{answer:{...ack,status:'applied'}},{answer:{...ack,status:'already-applied',revision:2}},{code:403}]){
  const f=fixture();f.options.retry=async()=>({command:structuredClone(command),code:200,answer:{...ack,status:'already-applied'},...patch});
  await assert.rejects(settle(f.options),assert.AssertionError);assert.deepEqual(f.calls,[]);
 }
});
test('failed durable readback is propagated rather than accepting closed form',async()=>{
 const f=fixture();f.options.assertUnchanged=async()=>{throw Error('durable state changed');};await assert.rejects(settle(f.options),/durable state changed/);assert.equal(f.count(),1);
});
