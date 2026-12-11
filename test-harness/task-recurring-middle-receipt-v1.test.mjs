import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareRecurringMiddleDeletionReceiptV1,verifyRecurringMiddleDeletionReceiptV1} from '../security/task-recurring-middle-receipt-v1.mjs';
const root='formalTask_root',id='rec-formalTask_root-2027-01-25',next='rec-formalTask_root-2027-02-25';
const scope={uid:'alice',roomId:'room-a'},intent={kind:'recurring-middle-delete',taskKey:id,expectedRevision:3,requestId:'delete-a',scope:'one',confirmation:'a'.repeat(64)};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function candidate(){
  const body={version:1,roomId:scope.roomId,uid:scope.uid,requestId:intent.requestId,committedAt:500,root,removed:{id,revision:4,parentId:root,nextId:next,occurrenceDate:'2027-01-25',generatedCount:2},consumedCount:2,edges:[],survivors:[]};
  const proof={...body,proofDigest:hash(['recurring-middle-removal-v1',body])};
  return {shared:{tasks:{[root]:{id:root,nextRecurringTaskId:next},[next]:{id:next,recurringParentId:root}}},operations:{taskLifecycleWrites:{alice:{old:{taskKey:id}}},taskLifecycleTombstones:{[id]:4},recurringMiddleRemovalsV1:{alice:{'delete-a':proof}}}};
}
function saved(){const room=candidate(),receipt=prepareRecurringMiddleDeletionReceiptV1(room,intent,scope);assert.ok(receipt);room.operations.taskLifecycleWrites.alice[intent.requestId]=receipt;return room;}
test('binds the exact intent, historical proof, original committed time and deleted revision without changing input',()=>{
  const room=candidate(),before=structuredClone(room),receipt=prepareRecurringMiddleDeletionReceiptV1(room,intent,scope);assert.ok(receipt);assert.deepEqual(room,before);
  assert.equal(receipt.kind,'recurring-middle-delete');assert.equal(receipt.taskKey,id);assert.equal(receipt.revision,4);assert.equal(receipt.rootId,root);assert.equal(receipt.authorUid,'alice');assert.equal(receipt.committedAt,500);assert.equal(receipt.proofDigest,room.operations.recurringMiddleRemovalsV1.alice['delete-a'].proofDigest);assert.match(receipt.digest,/^[a-f0-9]{64}$/);
  const stored=saved();assert.deepEqual(verifyRecurringMiddleDeletionReceiptV1(stored,intent,scope),receipt);
  assert.equal(prepareRecurringMiddleDeletionReceiptV1(stored,intent,scope),null);
});
test('same request cannot replay a different command, confirmation or room',()=>{
  const room=saved();for(const change of [{scope:'all'},{expectedRevision:4},{taskKey:root},{confirmation:'b'.repeat(64)},{requestId:'other'},{kind:'recurring-delete'}])assert.equal(verifyRecurringMiddleDeletionReceiptV1(room,{...intent,...change},scope),null);
  assert.equal(verifyRecurringMiddleDeletionReceiptV1(room,intent,{...scope,roomId:'room-b'}),null);assert.equal(verifyRecurringMiddleDeletionReceiptV1(room,intent,{...scope,uid:'bob'}),null);
});
test('rejects missing or changed receipt, proof or tombstone',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['delete-a'],r=>r.operations.taskLifecycleWrites.alice['delete-a'].revision++,r=>r.operations.taskLifecycleWrites.alice['delete-a'].extra=true,r=>r.operations.recurringMiddleRemovalsV1.alice['delete-a'].consumedCount++,r=>delete r.operations.taskLifecycleTombstones[id],r=>r.operations.taskLifecycleTombstones[id]++,r=>r.operations.recurringMiddleRemovalsV1.alice.other={}]){const room=saved();change(room);assert.equal(verifyRecurringMiddleDeletionReceiptV1(room,intent,scope),null);}
});
test('rejects a revived task, start record or any new shared or private reference',()=>{
  for(const change of [r=>r.shared.tasks[id]={id},r=>r.shared.taskStarts={[id]:{date:''}},r=>r.shared.schedules={s:{relatedTaskId:id}},r=>r.personal={bob:{inbox:{n:{taskId:id}}}},r=>r.internal={unknown:{[id]:true}},r=>r.shared.tasks[root].nextRecurringTaskId=id]){const room=saved();change(room);assert.equal(verifyRecurringMiddleDeletionReceiptV1(room,intent,scope),null);}
});
test('allows unrelated data and preserved historical receipts but rejects invalid room shape',()=>{
  const room=saved();room.personal={bob:{note:'Keep'}};room.operations.taskEdits={alice:{old:{taskKey:id}}};assert.ok(verifyRecurringMiddleDeletionReceiptV1(room,intent,scope));
  room.personal.bob.bad=undefined;assert.equal(verifyRecurringMiddleDeletionReceiptV1(room,intent,scope),null);
});
