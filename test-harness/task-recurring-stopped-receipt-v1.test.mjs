import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareRecurringStoppedReceiptV1,verifyRecurringStoppedReceiptV1,locateCommittedRecurringStopV1} from '../security/task-recurring-stopped-receipt-v1.mjs';
const root='formalTask_example',a='rec-formalTask_example-2027-01-25',b='rec-formalTask_example-2027-02-25',c='rec-formalTask_example-2027-03-25';
const scope={uid:'alice',roomId:'room-a'},intent={kind:'recurring-stop-delete',taskKey:b,expectedRevision:2,requestId:'stop-a',scope:'following',confirmation:'a'.repeat(64)};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
// Contract fixture represents an already reviewed stopped-suffix candidate.
// This file tests receipt binding, not the upstream topology or authority.
function candidate(){
  const body={version:1,roomId:scope.roomId,uid:scope.uid,requestId:intent.requestId,committedAt:500,root,stopAfterId:a,consumedCount:3,removed:[{id:b,revision:3,parentId:a,nextId:c,occurrenceDate:'2027-02-25',generatedCount:3},{id:c,revision:2,parentId:b,nextId:'',occurrenceDate:'2027-03-25',generatedCount:3}],edges:[],survivors:[{id:root},{id:a}]};
  return {shared:{tasks:{[root]:{id:root,nextRecurringTaskId:a},[a]:{id:a,recurringParentId:root,nextRecurringTaskId:''}}},operations:{taskLifecycleWrites:{alice:{old:{taskKey:b}}},taskLifecycleTombstones:{[b]:3,[c]:2},recurringStoppedSuffixV1:{alice:{'stop-a':{...body,proofDigest:hash(['recurring-stopped-suffix-v1',body])}}}}};
}
function saved(){const room=candidate(),receipt=prepareRecurringStoppedReceiptV1(room,intent,scope);assert.ok(receipt);room.operations.taskLifecycleWrites.alice[intent.requestId]=receipt;return room;}
test('one receipt binds all deleted slots and the exact confirmation without mutating the candidate',()=>{
  const room=candidate(),before=structuredClone(room),receipt=prepareRecurringStoppedReceiptV1(room,intent,scope);assert.ok(receipt);assert.deepEqual(room,before);
  assert.equal(receipt.rootId,root);assert.equal(receipt.stopAfterId,a);assert.equal(receipt.revision,3);assert.equal(receipt.committedAt,500);assert.deepEqual(receipt.deleted,[{id:b,revision:3},{id:c,revision:2}]);assert.equal(receipt.confirmation,intent.confirmation);assert.match(receipt.digest,/^[a-f0-9]{64}$/);
  const stored=saved();assert.deepEqual(verifyRecurringStoppedReceiptV1(stored,intent,scope),receipt);assert.equal(prepareRecurringStoppedReceiptV1(stored,intent,scope),null);
});
test('replay rejects any different confirmation, scope, target, actor or room',()=>{
  const room=saved();for(const change of [{scope:'one'},{expectedRevision:3},{taskKey:c},{confirmation:'b'.repeat(64)},{requestId:'other'},{kind:'recurring-delete'}])assert.equal(verifyRecurringStoppedReceiptV1(room,{...intent,...change},scope),null);
  assert.equal(verifyRecurringStoppedReceiptV1(room,intent,{...scope,roomId:'room-b'}),null);assert.equal(verifyRecurringStoppedReceiptV1(room,intent,{...scope,uid:'bob'}),null);
});
test('missing tombstones or changed proof and receipt invalidate a replay',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['stop-a'],r=>r.operations.taskLifecycleWrites.alice['stop-a'].deleted.pop(),r=>r.operations.taskLifecycleWrites.alice['stop-a'].committedAt++,r=>r.operations.recurringStoppedSuffixV1.alice['stop-a'].consumedCount++,r=>delete r.operations.taskLifecycleTombstones[c],r=>r.operations.taskLifecycleTombstones[c]++,r=>r.operations.recurringStoppedSuffixV1.alice.other={}]){const room=saved();change(room);assert.equal(verifyRecurringStoppedReceiptV1(room,intent,scope),null);}
});
test('the committed stop can be located by series without the original client request',()=>{
  const room=saved();assert.deepEqual(locateCommittedRecurringStopV1(room,scope.roomId,root),{uid:'alice',requestId:'stop-a',stopAfterId:a,committedAt:500});assert.equal(locateCommittedRecurringStopV1(candidate(),scope.roomId,root),null);assert.equal(locateCommittedRecurringStopV1(room,'room-b',root),null);assert.equal(locateCommittedRecurringStopV1(room,scope.roomId,'other'),null);
});
test('rejects revived rows, explicit starts, later references and competing removal markers',()=>{
  for(const change of [r=>r.shared.tasks[c]={id:c},r=>r.shared.taskStarts={[b]:{date:''}},r=>r.personal={bob:{note:c}},r=>r.shared.schedules={s:{relatedTaskId:b}},r=>r.shared.tasks[a].nextRecurringTaskId=b,r=>r.operations.recurringMiddleRemovalsV1={}]){const room=saved();change(room);assert.equal(locateCommittedRecurringStopV1(room,scope.roomId,root),null);}
});
