import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as ledger from '../security/task-recurring-removal-ledgers-v1.mjs';
const roomId='room-a',root='root-a';
const types={middle:['recurringMiddleRemovalsV1','recurring-middle-removal-v1','recurring-middle-delete','one'],stopped:['recurringStoppedSuffixV1','recurring-stopped-suffix-v1','recurring-stop-delete','following'],tail:['recurringTailSkipsV1','recurring-tail-skip-v1','recurring-tail-delete','one'],root:['recurringRootRemovalsV1','recurring-root-removal-v1','recurring-root-delete','one']};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function committed(ops,mode,{series=root,uid='alice',requestId='delete-a',date='2027-01-25',previous=null}={}){
  const [path,tag,kind,scope]=types[mode],removed={id:mode==='root'?series:'rec-'+series+'-'+date,revision:3,generatedCount:2};
  const body={version:1,roomId,uid,requestId,committedAt:500,root:series,removed:mode==='stopped'?[removed]:removed,consumedCount:4,...(previous?{previousProofDigest:previous.proofDigest}:{})};
  const proof={...body,proofDigest:hash([tag,body])},confirmation='a'.repeat(64),intent={kind,taskKey:removed.id,expectedRevision:2,requestId,scope,confirmation};
  const receipt={kind,taskKey:removed.id,revision:3,authorUid:uid,committedAt:500,rootId:series,proofDigest:proof.proofDigest,confirmation,digest:hash([kind+'-receipt-v1',roomId,uid,intent,proof.proofDigest])};
  return {proof,ops:{...ops,[path]:{...ops[path],[uid]:{...ops[path]?.[uid],[requestId]:proof}},taskLifecycleWrites:{...ops.taskLifecycleWrites,[uid]:{...ops.taskLifecycleWrites?.[uid],[requestId]:receipt}}}};
}
const mode=(ops,series=root,id=roomId)=>ledger.readRecurringLifecycleModeV1?.(ops,id,series);
test('no partial-removal evidence selects the original series only after a valid index',()=>{
  assert.equal(mode({}),'original');assert.equal(mode({taskLifecycleWrites:{alice:{create:{kind:'create-recurring'}}}}),'original');
});
test('select the exact committed deletion mode for each supported shape',()=>{
  for(const expected of ['middle','stopped','tail','root'])assert.equal(mode(committed({},expected).ops),expected);
});
test('a second interior removal selects the repeated mode without mutating prior evidence',()=>{
  const first=committed({},'middle'),second=committed(first.ops,'middle',{requestId:'delete-b',date:'2027-02-25',previous:first.proof}),before=structuredClone(second.ops);
  assert.equal(mode(second.ops),'repeated');assert.deepEqual(second.ops,before);
});
test('independent series select their own mode, not the mode of another series',()=>{
  const first=committed({},'middle'),second=committed(first.ops,'root',{series:'root-b',requestId:'delete-b'});
  assert.equal(mode(second.ops),'middle');assert.equal(mode(second.ops,'root-b'),'root');assert.equal(mode(second.ops,'root-c'),'original');
});
test('missing or tampered proof or receipt must not fall back to original mode',()=>{
  for(const corrupt of [o=>delete o.recurringMiddleRemovalsV1,o=>delete o.taskLifecycleWrites.alice['delete-a'],o=>o.recurringMiddleRemovalsV1.alice['delete-a'].proofDigest='b'.repeat(64),o=>o.taskLifecycleWrites.alice['delete-a'].confirmation='c'.repeat(64)]){
    const {ops}=committed({},'middle');corrupt(ops);assert.equal(mode(ops),null);assert.equal(mode(ops,'other-root'),null);
  }
});
test('unsupported mixed chains, invalid roots and wrong room fail closed',()=>{
  const a=committed({},'middle'),b=committed(a.ops,'tail',{requestId:'delete-b'});
  assert.equal(mode(b.ops),null);assert.equal(mode(a.ops,'__proto__'),null);assert.equal(mode(a.ops,root,'room-b'),null);assert.equal(mode(null),null);
});
