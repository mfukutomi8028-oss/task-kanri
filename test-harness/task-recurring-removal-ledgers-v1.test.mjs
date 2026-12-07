import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-removal-ledgers-v1.mjs';
const roomId='room-a',middle='recurringMiddleRemovalsV1',stop='recurringStoppedSuffixV1',tail='recurringTailSkipsV1',rootLedger='recurringRootRemovalsV1';
const types={ [middle]:['recurring-middle-removal-v1','recurring-middle-delete','one'],[stop]:['recurring-stopped-suffix-v1','recurring-stop-delete','following'],[tail]:['recurring-tail-skip-v1','recurring-tail-delete','one'],[rootLedger]:['recurring-root-removal-v1','recurring-root-delete','one']};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function proof(ledger,root,uid,requestId){
  const removed={id:ledger===rootLedger?root:'rec-'+root+'-2027-01-25',revision:2};
  const body={version:1,roomId,uid,requestId,committedAt:500,root,removed:ledger===stop?[removed]:removed};
  return {...body,proofDigest:hash([types[ledger][0],body])};
}
function receipt(ledger,p){
  const [,kind,scope]=types[ledger],slot=Array.isArray(p.removed)?p.removed[0]:p.removed,confirmation='a'.repeat(64),intent={kind,taskKey:slot.id,expectedRevision:slot.revision-1,requestId:p.requestId,scope,confirmation};
  return {kind,taskKey:slot.id,revision:slot.revision,authorUid:p.uid,committedAt:p.committedAt,rootId:p.root,proofDigest:p.proofDigest,confirmation,digest:hash([kind+'-receipt-v1',roomId,p.uid,intent,p.proofDigest])};
}
const append=(ops,ledger,p)=>m.appendRecurringRemovalProofV1(ops,ledger,p);
const read=(ops,ledger,uid,op)=>m.readRecurringRemovalProofV1(ops,roomId,ledger,uid,op);
const locate=(ops,ledger,root)=>m.locateRecurringRemovalProofV1(ops,roomId,ledger,root);
function commit(ops,ledger,p){
  const next=append(ops,ledger,p);assert.ok(next);
  const writes=next.taskLifecycleWrites??{};
  return {...next,taskLifecycleWrites:{...writes,[p.uid]:{...(writes[p.uid]??{}),[p.requestId]:receipt(ledger,p)}}};
}
const first=()=>proof(middle,'root-a','alice','delete-a');
test('separate series can share a ledger without overwriting existing proof or receipt',()=>{
  const a=first(),ops=commit({},middle,a),before=structuredClone(ops),b=proof(middle,'root-b','alice','delete-b');
  const next=append(ops,middle,b);assert.ok(next);assert.deepEqual(ops,before);assert.deepEqual(next[middle].alice['delete-a'],a);assert.deepEqual(next.taskLifecycleWrites,ops.taskLifecycleWrites);
  assert.deepEqual(read(next,middle,'alice','delete-b'),b);assert.equal(locate(next,middle,'root-b'),null);
  const committed=commit(ops,middle,b);assert.deepEqual(locate(committed,middle,'root-a'),{uid:'alice',requestId:'delete-a',proof:a});assert.deepEqual(locate(committed,middle,'root-b'),{uid:'alice',requestId:'delete-b',proof:b});
});
test('all four removal types can coexist for distinct series and actors',()=>{
  let ops={};const entries=[[middle,first()],[stop,proof(stop,'root-b','bob','delete-b')],[tail,proof(tail,'root-c','alice','delete-c')],[rootLedger,proof(rootLedger,'root-d','bob','delete-d')]];
  for(const [ledger,p] of entries)ops=commit(ops,ledger,p);
  for(const [ledger,p] of entries){assert.deepEqual(locate(ops,ledger,p.root),{uid:p.uid,requestId:p.requestId,proof:p});assert.deepEqual(read(ops,ledger,p.uid,p.requestId),p);}
  assert.equal(locate(ops,stop,'root-a'),null);assert.equal(read(ops,tail,'bob','delete-d'),null);
});
test('a second removal of the same series and an actor request ID collision remain prohibited',()=>{
  const ops=commit({},middle,first());for(const ledger of Object.keys(types))assert.equal(append(ops,ledger,proof(ledger,'root-a','bob','another')),null);
  assert.equal(append(ops,stop,proof(stop,'root-b','alice','delete-a')),null);
  const busy={...ops,taskLifecycleWrites:{...ops.taskLifecycleWrites,bob:{busy:{kind:'create'}}}};assert.equal(append(busy,stop,proof(stop,'root-b','bob','busy')),null);
  assert.ok(append(ops,stop,proof(stop,'root-b','bob','delete-a')));
});
test('foreign ledger must be committed and internally bound before a new candidate is accepted',()=>{
  const pending=append({},middle,first());assert.ok(pending);assert.equal(append(pending,stop,proof(stop,'root-b','bob','delete-b')),null);assert.equal(locate(pending,middle,'root-a'),null);
  for(const change of [o=>delete o.taskLifecycleWrites.alice['delete-a'],o=>o.taskLifecycleWrites.alice['delete-a'].digest='b'.repeat(64),o=>o[middle].alice['delete-a'].root='wrong',o=>o[middle].alice['delete-a'].roomId='room-b',o=>o[stop]={},o=>o[middle].bob={},o=>o[middle].alice.duplicate=o[middle].alice['delete-a']]){const ops=commit({},middle,first());change(ops);assert.equal(append(ops,stop,proof(stop,'root-b','bob','delete-b')),null);assert.equal(locate(ops,middle,'root-a'),null);}
});
test('reference exemptions apply to only the exact current proof and not another series',()=>{
  const path=['operations',middle,'alice','delete-a','removed','id'];assert.equal(m.isRecurringRemovalProofPathV1(path,middle,'alice','delete-a'),true);
  for(const p of [['operations',middle],['operations',middle,'alice'],['operations',middle,'alice','delete-b','removed','id'],['operations',stop,'alice','delete-a'],['shared',middle,'alice','delete-a']])assert.equal(m.isRecurringRemovalProofPathV1(p,middle,'alice','delete-a'),false);
});

// Exercise the real middle-deletion receipt writer, not just an envelope.
import {prepareRecurringMiddleDeletionReceiptV1,verifyRecurringMiddleDeletionReceiptV1,locateCommittedRecurringMiddleRemovalV1} from '../security/task-recurring-middle-receipt-v1.mjs';
test('actual middle-deletion receipts stay independent across two committed series',()=>{
  const room={shared:{tasks:{}},operations:{taskLifecycleWrites:{},taskLifecycleTombstones:{}}},intents=[];
  for(const [root,uid,requestId] of [['root-a','alice','delete-a'],['root-b','bob','delete-b']]){
    const {proofDigest,...base}=proof(middle,root,uid,requestId),body={...base,consumedCount:2,edges:[],survivors:[]};
    const p={...body,proofDigest:hash([types[middle][0],body])},slot=p.removed;
    const intent={kind:'recurring-middle-delete',taskKey:slot.id,expectedRevision:slot.revision-1,requestId,scope:'one',confirmation:'a'.repeat(64)},scope={roomId,uid};
    room.shared.tasks[root]={id:root};room.operations.taskLifecycleTombstones[slot.id]=slot.revision;
    room.operations=append(room.operations,middle,p);assert.ok(room.operations);
    const r=prepareRecurringMiddleDeletionReceiptV1(room,intent,scope);assert.ok(r);
    room.operations.taskLifecycleWrites[uid]??={};room.operations.taskLifecycleWrites[uid][requestId]=r;intents.push({root,intent,scope,r});
  }
  for(const {root,intent,scope,r} of intents){assert.deepEqual(verifyRecurringMiddleDeletionReceiptV1(room,intent,scope),r);assert.deepEqual(locateCommittedRecurringMiddleRemovalV1(room,roomId,root),{uid:scope.uid,requestId:intent.requestId,removedId:intent.taskKey,committedAt:500});}
});
