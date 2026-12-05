// Test-harness only. An observed durable commit is required before a test
// may exercise the explicit same-operation retry control. Never used by UI.
import assert from 'node:assert/strict';

export async function settleFormalAckReplay({command,ack,waitPhase,retry,assertUnchanged}){
 assert.equal(ack?.status,'applied','initial ACK must prove a committed operation');
 const original=structuredClone(command),expected={...structuredClone(ack),status:'already-applied'};
 let attempts=0;
 while(true){
  const phase=await waitPhase();
  if(phase==='confirmed')return attempts;
  assert.equal(phase,'uncertain','unexpected editor phase');
  assert.ok(attempts<2,'exact replay limit reached');
  const result=await retry();attempts++;
  assert.deepEqual(result.command,original,'replay must use the exact original command');
  assert.equal(result.code,200,'replay must receive a verified HTTP ACK');
  assert.deepEqual(result.answer,expected,'replay must confirm the historical commit, not a new write');
  await assertUnchanged();
 }
}
