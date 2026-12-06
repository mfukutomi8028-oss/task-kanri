import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareRecurringTailReceiptV1,verifyRecurringTailReceiptV1,locateCommittedRecurringTailSkipV1} from '../security/task-recurring-tail-receipt-v1.mjs';
const root='formalTask_example',tail='rec-formalTask_example-2027-01-25',next='rec-formalTask_example-2027-02-25';
const scope={uid:'alice',roomId:'room-a'},intent={kind:'recurring-tail-delete',taskKey:tail,expectedRevision:1,requestId:'skip-a',scope:'one',confirmation:'a'.repeat(64)};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
// Receipt contract fixture: the separate history reviewer owns the full topology proof.
function candidate(replace=true){
  const snapshot={id:next,rowDigest:'b'.repeat(64),revision:1,historyLength:1,historyDigest:'c'.repeat(64),staticDigest:'d'.repeat(64),status:'open',updatedAt:500};
  const replacement=replace?{id:next,date:'2027-02-25',dueDate:'2027-02-27',dueTime:'09:00',generatedCount:2,snapshot}:null;
  const body={version:1,roomId:scope.roomId,uid:scope.uid,requestId:intent.requestId,committedAt:500,root,mode:replace?'replace-tail':'exhausted',removed:{id:tail,revision:2,parentId:root,nextId:'',occurrenceDate:'2027-01-25',generatedCount:1},consumedCount:1,edge:{uid:'alice',op:'finish-a',receiptDigest:'e'.repeat(64)},survivors:[{id:root}],replacement};
  return {shared:{tasks:{[root]:{id:root,nextRecurringTaskId:replace?next:''},...(replace?{[next]:{id:next,recurringParentId:root,recurrenceRule:{seriesId:root,occurrenceDate:'2027-02-25'}}}:{})}},operations:{taskLifecycleWrites:{alice:{old:{taskKey:tail}}},taskLifecycleTombstones:{[tail]:2},recurringTailSkipsV1:{alice:{'skip-a':{...body,proofDigest:hash(['recurring-tail-skip-v1',body])}}}}};
}
function saved(replace=true){const room=candidate(replace),receipt=prepareRecurringTailReceiptV1(room,intent,scope);assert.ok(receipt);room.operations.taskLifecycleWrites.alice[intent.requestId]=receipt;return room;}
test('binds the original deletion confirmation and exact replacement or exhaustion without mutating input',()=>{
  for(const replace of [true,false]){const room=candidate(replace),before=structuredClone(room),receipt=prepareRecurringTailReceiptV1(room,intent,scope);assert.ok(receipt);assert.deepEqual(room,before);assert.equal(receipt.rootId,root);assert.equal(receipt.revision,2);assert.equal(receipt.committedAt,500);assert.equal(receipt.confirmation,intent.confirmation);assert.equal(receipt.successorId,replace?next:'');assert.equal(receipt.successorDate,replace?'2027-02-25':'');assert.match(receipt.digest,/^[a-f0-9]{64}$/);const stored=saved(replace);assert.deepEqual(verifyRecurringTailReceiptV1(stored,intent,scope),receipt);assert.equal(prepareRecurringTailReceiptV1(stored,intent,scope),null);}
});
test('a committed tail skip can be located without the original command, but an uncommitted candidate cannot',()=>{
  assert.deepEqual(locateCommittedRecurringTailSkipV1(saved(),scope.roomId,root),{uid:'alice',requestId:'skip-a',removedId:tail,committedAt:500});assert.equal(locateCommittedRecurringTailSkipV1(candidate(),scope.roomId,root),null);assert.equal(locateCommittedRecurringTailSkipV1(saved(),'room-b',root),null);assert.equal(locateCommittedRecurringTailSkipV1(saved(),scope.roomId,'other'),null);
});
test('replay requires the same confirmation, target, revision, scope, room and actor',()=>{
  const room=saved();for(const change of [{confirmation:'b'.repeat(64)},{taskKey:root},{expectedRevision:2},{scope:'following'},{requestId:'other'},{kind:'recurring-delete'}])assert.equal(verifyRecurringTailReceiptV1(room,{...intent,...change},scope),null);assert.equal(verifyRecurringTailReceiptV1(room,intent,{...scope,roomId:'room-b'}),null);assert.equal(verifyRecurringTailReceiptV1(room,intent,{...scope,uid:'bob'}),null);
});
test('rejects altered receipt, missing tombstone, resurrected task, broken replacement and new external reference',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['skip-a'],r=>r.operations.taskLifecycleWrites.alice['skip-a'].successorId='other',r=>delete r.operations.taskLifecycleTombstones[tail],r=>r.shared.tasks[tail]={id:tail},r=>delete r.shared.tasks[next],r=>r.shared.tasks[root].nextRecurringTaskId='',r=>r.shared.tasks[next].recurrenceRule.occurrenceDate='2027-02-26',r=>r.personal={bob:{note:tail}},r=>r.shared.taskStarts={[tail]:{date:''}},r=>r.operations.recurringTailSkipsV1.alice.other={}]){const room=saved();change(room);assert.equal(verifyRecurringTailReceiptV1(room,intent,scope),null);}
});
test('later legitimate changes on the replacement do not invalidate the receipt locator, which is not a history reviewer',()=>{
  const room=saved();room.shared.tasks[next].nextRecurringTaskId='rec-formalTask_example-2027-03-25';room.shared.tasks[next].revision=2;room.personal={bob:{note:'Keep'}};assert.ok(locateCommittedRecurringTailSkipV1(room,scope.roomId,root));
});
