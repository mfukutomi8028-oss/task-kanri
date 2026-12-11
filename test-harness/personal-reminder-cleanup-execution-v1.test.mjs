import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from './staged-auth-ui-v580/formal-personal-reminder-runtime-v1.mjs';
const scope={status:'bound',uid:'alice',roomId:'room',role:'viewer',displayName:'Alice',canWriteShared:false};
const expected={at:1800000000000,note:'check',updatedAt:1799999999999};
const items=[{taskKey:'first',expected,expectedTaskRevision:4},{taskKey:'second',expected,expectedTaskRevision:5}];
const ctx={scope,board:{}};
function harness(overrides={}){
  const calls=[],claimed=[];let refreshed=0,reauth=0,seq=0;
  const args={items,ctx,claim:item=>{claimed.push(item.taskKey);return true;},isCurrent:()=>true,makeRequestId:()=>`auto-${++seq}`,
    writeBoard:async(actor,route,command,fence)=>{assert.equal(actor,scope);assert.equal(route,'reminder-write');assert.equal(fence(),true);calls.push(command);return {status:'applied',taskKey:command.taskKey,requestId:command.requestId,cleared:true};},
    onReconcile:async()=>{refreshed++;},onAuthorityLoss:async()=>{reauth++;},...overrides};
  return {args,calls,claimed,refreshed:()=>refreshed,reauth:()=>reauth};
}
const execute=args=>{assert.equal(typeof runtime.executeFormalReminderCleanupV1,'function');return runtime.executeFormalReminderCleanupV1(args);};
test('sends only exact completion-bound commands for the claimed own rows and reloads once',async()=>{
  const h=harness();await execute(h.args);
  assert.deepEqual(h.calls,[{kind:'reminder-completed-clear',requestId:'auto-1',taskKey:'first',expected,expectedTaskRevision:4},{kind:'reminder-completed-clear',requestId:'auto-2',taskKey:'second',expected,expectedTaskRevision:5}]);
  assert.deepEqual(h.claimed,['first','second']);assert.equal(h.refreshed(),1);assert.equal(h.reauth(),0);
});
test('does not dispatch when the snapshot fence or runtime claim is unavailable',async()=>{
  const stale=harness({isCurrent:()=>false});await execute(stale.args);assert.deepEqual(stale.calls,[]);assert.deepEqual(stale.claimed,[]);assert.equal(stale.refreshed(),0);
  const unclaimed=harness({claim:()=>false});await execute(unclaimed.args);assert.deepEqual(unclaimed.calls,[]);assert.equal(unclaimed.refreshed(),0);
});
test('does not dispatch a malformed command or claim it as attempted',async()=>{
  const h=harness({makeRequestId:()=>''});await execute(h.args);assert.deepEqual(h.calls,[]);assert.deepEqual(h.claimed,[]);assert.equal(h.refreshed(),0);
});
test('stops at an uncertain or mismatched response and reconciles without another write',async()=>{
  for(const result of [null,{status:'conflict'},{status:'applied',taskKey:'wrong',requestId:'auto-1',cleared:true}]){
    let dispatched=0;const h=harness({writeBoard:async()=>{dispatched++;return result;}});await execute(h.args);
    assert.equal(dispatched,1);assert.deepEqual(h.claimed,['first']);assert.equal(h.refreshed(),1);assert.equal(h.reauth(),0);
  }
});
test('authority loss stops cleanup and requests a fresh authority check instead of normal reload',async()=>{
  let dispatched=0;const h=harness({writeBoard:async()=>{dispatched++;return {status:'forbidden'};}});await execute(h.args);
  assert.equal(dispatched,1);assert.equal(h.refreshed(),0);assert.equal(h.reauth(),1);
});
test('late acknowledgement after scope or editor change cannot cause another write or board refresh',async()=>{
  let current=true,dispatched=0;const h=harness({isCurrent:()=>current,writeBoard:async(_scope,_route,cmd)=>{dispatched++;current=false;return {status:'applied',taskKey:cmd.taskKey,requestId:cmd.requestId,cleared:true};}});await execute(h.args);
  assert.equal(dispatched,1);assert.equal(h.refreshed(),0);assert.equal(h.reauth(),0);
});
