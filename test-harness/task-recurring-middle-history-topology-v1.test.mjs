import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-removal-proof-v1.mjs';
const root='formalTask_root',roomId='room-a',kind='recurring-middle-delete',ledger='recurringMiddleRemovalsV1';
const ids=[root,...Array.from({length:6},(_,i)=>'rec-'+root+'-2027-0'+(i+1)+'-25')];
const [r,a,b,c,d,e,f]=ids;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const seal=body=>({...body,proofDigest:hash(['recurring-middle-removal-v1',body])});
const snapshot=id=>({id,rowDigest:'a'.repeat(64)});
function proof(uid,requestId,at,count,removed,parent,next,survivors,previous=null){
  return seal({version:1,roomId,uid,requestId,committedAt:at,root,consumedCount:count,removed:{id:removed,revision:3,parentId:parent,nextId:next,occurrenceDate:removed.slice(-10),generatedCount:ids.indexOf(removed)+1},survivors:survivors.map(snapshot),...(previous?{previousProofDigest:previous.proofDigest}:{})});
}
function store(ops,p){
  const confirmation='a'.repeat(64),intent={kind,taskKey:p.removed.id,expectedRevision:p.removed.revision-1,requestId:p.requestId,scope:'one',confirmation};
  const receipt={kind,taskKey:intent.taskKey,revision:p.removed.revision,authorUid:p.uid,committedAt:p.committedAt,rootId:p.root,proofDigest:p.proofDigest,confirmation,digest:hash([kind+'-receipt-v1',roomId,p.uid,intent,p.proofDigest])};
  return {...ops,[ledger]:{...(ops[ledger]??{}),[p.uid]:{...(ops[ledger]?.[p.uid]??{}),[p.requestId]:p}},taskLifecycleWrites:{...(ops.taskLifecycleWrites??{}),[p.uid]:{...(ops.taskLifecycleWrites?.[p.uid]??{}),[p.requestId]:receipt}}};
}
function fixture(two=true){
  const p=proof('alice','first',500,4,a,r,b,[r,b,c,d]),q=proof('bob','second',600,5,c,b,d,[r,b,d,e],p);
  const live=two?[r,b,d,e,f]:[r,b,c,d,e,f],tasks=Object.fromEntries(live.map((id,i)=>[id,{id,revision:4,recurringParentId:live[i-1]??'',nextRecurringTaskId:live[i+1]??'',recurrenceRule:{seriesId:root,occurrenceDate:id===root?'':id.slice(-10),generatedCount:ids.indexOf(id)+Number(i<live.length-1)}}]));
  const room={shared:{tasks},operations:{...store(two?store({},p):{},two?q:p),taskLifecycleTombstones:{[a]:3,...(two?{[c]:3}:{})}}};
  return {room,series:{root,ids:live},p,q};
}
const plan=(x,selected=b)=>m.planRecurringMiddleHistoryRemovalV1?.(x.room,x.series,selected,roomId)??null;

test('second middle removal uses historical positions and preserves count after later generation',()=>{
  const x=fixture(false),before=structuredClone(x),result=plan(x);assert.ok(result);assert.deepEqual(result.removed,[{id:b,revision:5,parentId:r,nextId:c,occurrenceDate:'2027-02-25',generatedCount:3}]);
  assert.equal(result.consumedCount,6);assert.deepEqual(result.survivorIds,[r,c,d,e,f]);assert.deepEqual(result.historicalIds,ids);assert.equal(result.previousProofDigest,x.p.proofDigest);assert.equal(result.replacement,null);assert.deepEqual(x,before);
  assert.equal(m.planRecurringRemovalProofV1(x.room,x.series,b,'one'),null);
});
test('third removal bridges adjacent historical gaps without reducing the consumed count',()=>{
  const x=fixture(),result=plan(x);assert.ok(result);assert.deepEqual(result.removed,[{id:b,revision:5,parentId:r,nextId:d,occurrenceDate:'2027-02-25',generatedCount:3}]);assert.deepEqual(result.survivorIds,[r,d,e,f]);assert.equal(result.consumedCount,6);assert.deepEqual(result.historicalIds,ids);assert.equal(result.previousProofDigest,x.q.proofDigest);
});
test('archived deletion must match the real historical neighbors and exact surviving prefix',()=>{
  for(const change of [p=>({...p,removed:{...p.removed,parentId:r}}),p=>({...p,removed:{...p.removed,nextId:e}}),p=>({...p,survivors:[r,d,b,e].map(snapshot)}),p=>({...p,consumedCount:6}),p=>({...p,removed:{...p.removed,generatedCount:3}})]){
    const x=fixture(),{proofDigest,...body}=x.q,changed=seal(change(body));x.room.operations=store(x.room.operations,changed);assert.equal(plan(x),null);
  }
});
test('rejects missing tombstones, restored slots, count resets, incomplete series and foreign links',()=>{
  for(const change of [x=>delete x.room.operations.taskLifecycleTombstones[a],x=>x.room.shared.tasks[a]={id:a},x=>x.room.shared.tasks[b].recurrenceRule.generatedCount=2,x=>x.room.shared.tasks[d].recurringParentId=c,x=>x.room.shared.tasks.extra={id:'extra',recurrenceRule:{seriesId:root}},x=>x.room.shared.tasks.extra={id:'extra',nextRecurringTaskId:a},x=>x.series.ids.splice(2,1),x=>x.room.shared.taskStarts={[c]:{date:''}}]){const x=fixture();change(x);assert.equal(plan(x),null);}
});
test('root, current tail and already removed targets are not supported by the repeated-middle planner',()=>{
  const x=fixture();for(const selected of [r,f,a,c,'other'])assert.equal(plan(x,selected),null);
  assert.equal(m.planRecurringMiddleHistoryRemovalV1?.(x.room,x.series,b,'room-b')??null,null);
});
