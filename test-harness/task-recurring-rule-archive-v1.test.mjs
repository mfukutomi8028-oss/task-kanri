import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {archiveRecurringRuleUpdatesV1} from '../security/task-recurring-rule-evidence-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const root='formalTask_'+'a'.repeat(64),child='rec-'+root+'-2027-01-25',roomId='room-a';
const repeat=count=>({method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count,endDate:'',selectedDates:[]}});
const proof=r=>hash(['task-recurring-rule-v1',roomId,root,r]);
const text='\u7e70\u308a\u8fd4\u3057\u6761\u4ef6\u3092\u5909\u66f4\u3057\u307e\u3057\u305f\u3002';
const event=(uid,op,at,author)=>({id:'taskAction_'+hash([uid,op]),author,text,createdAt:at});
const update=(uid,op,at,rev,selected,selectedRev,from,to)=>({uid,op,r:{kind:'recurring-rule-update',taskKey:root,revision:rev,digest:'c'.repeat(64),authorUid:uid,committedAt:at,selectedId:selected,selectedRevision:selectedRev,previousRuleDigest:proof(repeat(from)),recurrenceDigest:proof(repeat(to)),previousRuleJson:JSON.stringify(repeat(from))}});
function fixture(){
  const first=update('alice','rule-a',200,2,root,2,4,3),second=update('bob','rule-b',400,4,child,2,3,2);
  const source={id:root,revision:4,createdAt:100,history:[event('alice','rule-a',200,'Alice'),event('bob','rule-b',400,'Bob')]};
  const row={id:child,revision:2,createdAt:300,history:[event('bob','rule-b',400,'Bob')]};
  return {roomId,root,rootRevision:4,rootCreatedAt:100,committedAt:500,initialDigest:proof(repeat(4)),currentRepeat:repeat(2),updates:[second,first],source,survivors:{[child]:{row,revision:2}}};
}
const run=x=>archiveRecurringRuleUpdatesV1(x);
test('archives ordered exact receipt digests across root and child rule changes',()=>{
  const f=fixture(),before=structuredClone(f),result=run(f);assert.deepEqual(result,[...f.updates].reverse().map(({uid,op,r})=>({uid,op,receiptDigest:hash(canonical(r))})));assert.deepEqual(f,before);
});
test('the deleted root event can be absent only in the archived view while surviving selected evidence remains required',()=>{
  const f=fixture(),expected=run(f);assert.ok(expected);f.source=null;assert.deepEqual(run(f),expected);f.survivors[child].row.history=[];assert.equal(run(f),null);
});
test('rejects broken digest chain, noncanonical previous rule, unrelated selection and revision collisions',()=>{
  for(const change of [f=>f.updates.pop(),f=>f.updates[0].r.previousRuleDigest='d'.repeat(64),f=>f.updates[0].r.previousRuleJson=' '+f.updates[0].r.previousRuleJson,f=>f.updates[0].r.selectedId='outside',f=>f.updates[0].r.revision=2,f=>f.updates[0].r.selectedRevision=3,f=>f.updates[0].r.authorUid='alice',f=>f.currentRepeat=repeat(1)]){const f=fixture();change(f);assert.equal(run(f),null);}
});
test('rejects missing, duplicate or mismatched live source and selected history events',()=>{
  for(const change of [f=>f.source.history.shift(),f=>f.source.history.push(f.source.history[0]),f=>f.survivors[child].row.history[0].author='Other',f=>f.updates[0].r.committedAt=501,f=>f.updates[0].r.committedAt=50,f=>f.survivors[child].row.createdAt=401]){const f=fixture();change(f);assert.equal(run(f),null);}
});
test('an empty archive cannot substitute for an actual rule change',()=>{
  const f=fixture();f.updates=[];assert.equal(run(f),null);f.currentRepeat=repeat(4);assert.deepEqual(run(f),[]);
});
