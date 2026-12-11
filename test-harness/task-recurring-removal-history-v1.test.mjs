import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-removal-ledgers-v1.mjs';
const roomId='room-a',ledger='recurringMiddleRemovalsV1',kind='recurring-middle-delete',root='root-a';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const seal=body=>({...body,proofDigest:hash(['recurring-middle-removal-v1',body])});
const make=(uid,requestId,date,committedAt,consumedCount,previous=null,series=root)=>seal({version:1,roomId,uid,requestId,committedAt,root:series,removed:{id:'rec-'+series+'-'+date,revision:3,parentId:series,nextId:'rec-'+series+'-2027-06-25',occurrenceDate:date,generatedCount:2},consumedCount,...(previous?{previousProofDigest:previous.proofDigest}:{})});
const a=()=>make('alice','z-first','2027-01-25',500,5);
const b=p=>make('bob','a-second','2027-02-25',500,5,p);
const c=p=>make('alice','m-third','2027-03-25',700,6,p);
function receipt(p){
  const confirmation='a'.repeat(64),intent={kind,taskKey:p.removed.id,expectedRevision:p.removed.revision-1,requestId:p.requestId,scope:'one',confirmation};
  return {kind,taskKey:intent.taskKey,revision:p.removed.revision,authorUid:p.uid,committedAt:p.committedAt,rootId:p.root,proofDigest:p.proofDigest,confirmation,digest:hash([kind+'-receipt-v1',roomId,p.uid,intent,p.proofDigest])};
}
function store(ops,p){
  return {...ops,[ledger]:{...(ops[ledger]??{}),[p.uid]:{...(ops[ledger]?.[p.uid]??{}),[p.requestId]:p}},taskLifecycleWrites:{...(ops.taskLifecycleWrites??{}),[p.uid]:{...(ops.taskLifecycleWrites?.[p.uid]??{}),[p.requestId]:receipt(p)}}};
}
const append=(ops,p)=>m.appendRecurringMiddleHistoryProofV1?.(ops,p)??null;
const read=(ops,series=root)=>m.readRecurringRemovalHistoryV1?.(ops,roomId,series)??null;
const history=()=>{const p=a(),q=b(p),r=c(q);return {p,q,r,ops:store(store(store({},p),q),r)};};
const reseal=(p,changes)=>{const {proofDigest,...body}=p;return seal({...body,...changes});};

test('committed removals are returned in explicit predecessor order even at the same timestamp',()=>{
  const {p,q,r,ops}=history(),before=structuredClone(ops),ordered=read(ops);
  assert.deepEqual(ordered?.map(x=>x.proof),[p,q,r]);assert.deepEqual(ordered?.map(x=>x.requestId),['z-first','a-second','m-third']);assert.deepEqual(ops,before);
});
test('a second candidate appends without replacing previous proof or receipt and stays uncommitted',()=>{
  const p=a(),ops=store({},p),before=structuredClone(ops),q=b(p),pending=append(ops,q);assert.ok(pending);assert.deepEqual(ops,before);assert.deepEqual(pending[ledger].alice['z-first'],p);assert.deepEqual(pending[ledger].bob['a-second'],q);assert.deepEqual(pending.taskLifecycleWrites,ops.taskLifecycleWrites);assert.equal(read(pending),null);assert.equal(append(pending,c(q)),null);
  const saved=store(pending,q);assert.deepEqual(read(saved).map(x=>x.proof),[p,q]);
});
test('missing predecessor, fork, duplicate removed slot, reversed time or reset count are refused',()=>{
  const {p,q,r,ops}=history();
  for(const bad of [reseal(r,{previousProofDigest:p.proofDigest}),reseal(r,{previousProofDigest:'b'.repeat(64)}),reseal(r,{removed:p.removed}),reseal(r,{committedAt:499}),reseal(r,{consumedCount:4})]){
    assert.equal(read(store(store(store({},p),q),bad)),null);assert.equal(append(store(store({},p),q),bad),null);
  }
  const missing=structuredClone(ops);delete missing[ledger].bob;delete missing.taskLifecycleWrites.bob;assert.equal(read(missing),null);
});
test('orphan or tampered receipt cannot hide a deleted history entry',()=>{
  const {ops}=history();
  for(const change of [o=>delete o[ledger].alice['m-third'],o=>delete o.taskLifecycleWrites.alice['m-third'],o=>o.taskLifecycleWrites.bob['a-second'].confirmation='b'.repeat(64),o=>o[ledger].bob['a-second'].removed.revision++,o=>o.taskLifecycleWrites.alice['z-first'].proofDigest='f'.repeat(64)]){const damaged=structuredClone(ops);change(damaged);assert.equal(read(damaged),null);}
});
test('legacy single-removal readers reject repeated histories but an independent series stays accessible',()=>{
  const {ops}=history(),other=make('carol','other','2027-01-25',700,2,null,'root-b'),all=store(ops,other);
  assert.equal(m.readRecurringRemovalProofV1(all,roomId,ledger,'alice','z-first'),null);assert.equal(m.locateRecurringRemovalProofV1(all,roomId,ledger,root),null);
  assert.deepEqual(m.locateRecurringRemovalProofV1(all,roomId,ledger,'root-b'),{uid:'carol',requestId:'other',proof:other});
  const next=make('alice','another','2027-01-25',800,2,null,'root-c');assert.ok(m.appendRecurringRemovalProofV1(all,ledger,next));
  assert.equal(m.appendRecurringRemovalProofV1(store({},a()),ledger,b(a())),null);
});
test('new chain append rejects request collisions, missing prior commitment and other room or series links',()=>{
  const p=a(),ops=store({},p),q=b(p);
  assert.equal(append({},q),null);assert.equal(append({[ledger]:{alice:{'z-first':p}}},q),null);
  assert.equal(append(ops,reseal(q,{roomId:'room-b'})),null);assert.equal(append(ops,reseal(q,{root:'root-b',removed:{...q.removed,id:'rec-root-b-2027-02-25'}})),null);
  assert.equal(append(ops,reseal(q,{uid:'alice',requestId:'z-first'})),null);
  const used={...ops,taskLifecycleWrites:{...ops.taskLifecycleWrites,bob:{'a-second':{kind:'create'}}}};assert.equal(append(used,q),null);
});
