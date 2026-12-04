import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const row={id:'formalSchedule_'+'a'.repeat(64),title:'Stored meeting',startAt:'2026-12-04T00:30:12.345Z',endAt:'2026-12-04T01:30:12.345Z',editor:{revision:4,assignee:'Bob',category:'Meeting',location:'Room',memo:'Saved memo'}};
const intent={kind:'delete',requestId:'delete1',scheduleId:row.id,expectedRevision:4};
const eligible={status:'ok',review:{status:'eligible'}};
function fixture({response=eligible,confirm=true,afterReview=()=>{},afterConfirm=()=>{}}={}){
 let current=true;const reads=[],prompts=[];
 const run=(command=intent,target=row,s=scope)=>{
  assert.equal(typeof mod.prepareScheduleDeletion,'function','deletion consent gate missing');
  return mod.prepareScheduleDeletion({scope:s,intent:command,row:target,isCurrent:()=>current,reviewScheduleDeletion:async(a,c,valid)=>{assert.equal(a,s);assert.ok(valid());reads.push(structuredClone(c));afterReview();return response;},confirmDeletion:message=>{prompts.push(message);afterConfirm();return confirm;}});
 };
 return {run,reads,prompts,revoke:()=>{current=false;}};
}
test('eligible deletion requires positive consent and uses the exact captured command and saved target',async()=>{
 const command=structuredClone(intent),target=structuredClone(row);const f=fixture({afterReview:()=>{command.scheduleId='tampered';command.expectedRevision=9;target.title='Tampered';target.editor.assignee='Mallory';}});
 const result=await f.run(command,target);assert.deepEqual(result,{status:'ready',intent});assert.deepEqual(f.reads,[intent]);assert.equal(f.prompts.length,1);assert.match(f.prompts[0],/Stored meeting/);assert.match(f.prompts[0],/Bob/);assert.match(f.prompts[0],/2026-12-04 09:30:12.345/);assert.match(f.prompts[0],/2026-12-04 10:30:12.345/);assert.doesNotMatch(f.prompts[0],/Tampered|Mallory/);assert.ok(Object.isFrozen(result.intent));
});
test('declining deletion or nonboolean consent cannot produce a command',async()=>{
 for(const confirm of [false,undefined,'yes',1,null]){const f=fixture({confirm:confirm===undefined?false:confirm});assert.deepEqual(await f.run(),{status:'cancelled'});assert.equal(f.prompts.length,1);}
});
test('legacy, uneditable, mismatched, stale or forged targets fail before review',async()=>{
 for(const [command,target] of [[intent,{...row,id:'legacy'}],[{...intent,scheduleId:'legacy'},{...row,id:'legacy'}],[intent,{...row,editor:undefined}],[{...intent,expectedRevision:3},row],[{...intent,extra:true},row],[{...intent,requestId:'../bad'},row],[{...intent,kind:'update'},row]]){const f=fixture();assert.deepEqual(await f.run(command,target),{status:'invalid-request'});assert.deepEqual(f.reads,[]);assert.deepEqual(f.prompts,[]);}
});
test('unbound or read-only users cannot request deletion eligibility',async()=>{
 for(const s of [{...scope,status:'locked'},{...scope,role:'viewer'},{...scope,canWriteShared:false}]){const f=fixture();assert.deepEqual(await f.run(intent,row,s),{status:'forbidden'});assert.deepEqual(f.reads,[]);}
});
test('scope loss before review, after review or during confirmation prevents deletion',async()=>{
 const f=fixture();f.revoke();assert.deepEqual(await f.run(),{status:'stale'});assert.deepEqual(f.reads,[]);
 const g=fixture({afterReview:()=>g.revoke()});assert.deepEqual(await g.run(),{status:'stale'});assert.deepEqual(g.prompts,[]);
 const h=fixture({afterConfirm:()=>h.revoke()});assert.deepEqual(await h.run(),{status:'stale'});assert.equal(h.prompts.length,1);
});
test('denied or malformed eligibility never asks for confirmation or yields deletion',async()=>{
 for(const status of ['conflict','forbidden','unauthenticated','unavailable','invalid-request']){const f=fixture({response:{status}});assert.deepEqual(await f.run(),{status});assert.deepEqual(f.prompts,[]);}
 for(const response of [null,{status:'ok',review:{status:'eligible',private:'synthetic'}},{status:'ok',review:{status:'clear'}},{...eligible,unexpected:true}]){const f=fixture({response});assert.deepEqual(await f.run(),{status:'unavailable'});assert.deepEqual(f.prompts,[]);}
 const f=fixture({afterReview:()=>{throw Error('offline');}});assert.deepEqual(await f.run(),{status:'unavailable'});assert.deepEqual(f.prompts,[]);
});
