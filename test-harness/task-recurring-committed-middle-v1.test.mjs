import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-middle-receipt-v1.mjs';
const root='formalTask_root',id='rec-formalTask_root-2027-01-25',next='rec-formalTask_root-2027-02-25';
const scope={uid:'alice',roomId:'room-a'},intent={kind:'recurring-middle-delete',taskKey:id,expectedRevision:3,requestId:'delete-a',scope:'one',confirmation:'a'.repeat(64)};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function candidate(){
  const body={version:1,roomId:scope.roomId,uid:scope.uid,requestId:intent.requestId,committedAt:500,root,removed:{id,revision:4,parentId:root,nextId:next,occurrenceDate:'2027-01-25',generatedCount:2},consumedCount:2,edges:[],survivors:[]};
  return {shared:{tasks:{[root]:{id:root,nextRecurringTaskId:next},[next]:{id:next,recurringParentId:root}}},operations:{taskLifecycleWrites:{alice:{old:{taskKey:id}}},taskLifecycleTombstones:{[id]:4},recurringMiddleRemovalsV1:{alice:{'delete-a':{...body,proofDigest:hash(['recurring-middle-removal-v1',body])}}}}};
}
function saved(){const room=candidate(),receipt=m.prepareRecurringMiddleDeletionReceiptV1(room,intent,scope);assert.ok(receipt);room.operations.taskLifecycleWrites.alice[intent.requestId]=receipt;return room;}
const locate=(room,roomId=scope.roomId,rootId=root)=>typeof m.locateCommittedRecurringMiddleRemovalV1==='function'?m.locateCommittedRecurringMiddleRemovalV1(room,roomId,rootId):null;
test('committed proof can be located without the original client command',()=>{
  const room=saved(),before=structuredClone(room);
  assert.equal(room.operations.taskLifecycleWrites.alice['delete-a'].confirmation,intent.confirmation);
  assert.deepEqual(locate(room),{uid:'alice',requestId:'delete-a',removedId:id,committedAt:500});assert.deepEqual(room,before);
  assert.ok(m.verifyRecurringMiddleDeletionReceiptV1(room,intent,scope));
});
test('an uncommitted candidate or another series or room cannot be used for later operations',()=>{
  assert.equal(locate(candidate()),null);assert.equal(locate(saved(),'room-b'),null);assert.equal(locate(saved(),scope.roomId,'other-root'),null);
});
test('stored confirmation, receipt digest, tombstone, and unique locator are required',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['delete-a'].confirmation,r=>r.operations.taskLifecycleWrites.alice['delete-a'].confirmation='b'.repeat(64),r=>r.operations.taskLifecycleWrites.alice['delete-a'].digest='b'.repeat(64),r=>r.operations.taskLifecycleWrites.alice['delete-a'].committedAt++,r=>delete r.operations.taskLifecycleTombstones[id],r=>r.operations.recurringMiddleRemovalsV1.bob={},r=>r.operations.recurringMiddleRemovalsV1.alice.other={}]){const room=saved();change(room);assert.equal(locate(room),null);}
});
test('later dependency or revived task prevents use of the historical deletion receipt',()=>{
  for(const change of [r=>r.shared.tasks[id]={id},r=>r.shared.taskStarts={[id]:{date:''}},r=>r.personal={bob:{inbox:{a:{taskId:id}}}},r=>r.shared.schedules={s:{relatedTaskId:id}}]){const room=saved();change(room);assert.equal(locate(room),null);}
});
test('later unrelated updates and a different current actor do not erase a valid historical locator',()=>{
  const room=saved();room.personal={bob:{note:'Keep'}};room.internal={identities:{alice:{approved:false},bob:{approved:true}}};
  assert.deepEqual(locate(room),{uid:'alice',requestId:'delete-a',removedId:id,committedAt:500});
});
