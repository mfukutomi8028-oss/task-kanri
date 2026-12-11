// Shared rule digest and archive verification for reviewed recurring series.
// The caller must establish room authority and bind archived locators to the
// server-owned removal proof. An absent source alone is not authorization.
import {createHash} from 'node:crypto';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {canonicalTaskRecurrenceV1} from './task-recurrence-create-v1.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export function recurringRuleProofV1(roomId,root,repeat){
  const canonical=canonicalTaskRecurrenceV1(repeat);
  return safeKey(roomId)&&key(root)&&canonical?hash(['task-recurring-rule-v1',roomId,root,canonical]):null;
}
// The generation reviewer separately proves each receipt against its root
// history event and author. This helper checks the immutable digest chain.
export function reviewRecurringRuleProofChainV1(initial,current,receipts){
  if(!digest(initial)||!digest(current)||!Array.isArray(receipts)||receipts.length>500||!receipts.every(r=>record(r)&&digest(r.previousRuleDigest)&&digest(r.recurrenceDigest)&&revision(r.revision)&&r.revision>1&&r.previousRuleDigest!==r.recurrenceDigest))return false;
  let proof=initial,revisionBefore=1;
  for(const receipt of [...receipts].sort((a,b)=>a.revision-b.revision)){
    if(receipt.revision<=revisionBefore||receipt.previousRuleDigest!==proof)return false;
    proof=receipt.recurrenceDigest;revisionBefore=receipt.revision;
  }
  return proof===current;
}
const receiptKeys=['kind','taskKey','revision','digest','authorUid','committedAt','selectedId','selectedRevision','previousRuleDigest','recurrenceDigest','previousRuleJson'];
const message='\u7e70\u308a\u8fd4\u3057\u6761\u4ef6\u3092\u5909\u66f4\u3057\u307e\u3057\u305f\u3002';
function event(row,uid,op,at){
  const id='taskAction_'+hash([uid,op]),events=Array.isArray(row?.history)?row.history.filter(e=>e?.id===id):[];
  return events.length===1&&events[0].createdAt===at&&events[0].text===message&&typeof events[0].author==='string'&&events[0].author.length>0&&events[0].author.length<=64?events[0]:null;
}
export function archiveRecurringRuleUpdatesV1({roomId,root,rootRevision,rootCreatedAt,committedAt,initialDigest,currentRepeat,updates,source=null,survivors={}}={}){
  try{
    if(!safeKey(roomId)||!key(root)||!revision(rootRevision)||!stamp(rootCreatedAt)||!stamp(committedAt)||rootCreatedAt>committedAt||!Array.isArray(updates)||updates.length>500||!record(survivors))return null;
    if(source!==null&&(!record(source)||source.id!==root||source.revision!==rootRevision||source.createdAt!==rootCreatedAt))return null;
    const current=recurringRuleProofV1(roomId,root,currentRepeat);
    if(!reviewRecurringRuleProofChainV1(initialDigest,current,updates.map(x=>x?.r)))return null;
    const archive=[],seen=new Set();let previousAt=rootCreatedAt;
    for(const {uid,op,r} of [...updates].sort((a,b)=>a.r.revision-b.r.revision)){
      if(!safeKey(uid)||!safeKey(op)||!exact(r,receiptKeys)||r.kind!=='recurring-rule-update'||r.taskKey!==root||r.authorUid!==uid||!digest(r.digest)||r.revision>rootRevision||!stamp(r.committedAt)||r.committedAt<previousAt||r.committedAt>committedAt||!key(r.selectedId)||!revision(r.selectedRevision)||r.selectedRevision<2||typeof r.previousRuleJson!=='string'||r.previousRuleJson.length>8192)return null;
      const locator=uid+'/'+op;if(seen.has(locator))return null;seen.add(locator);
      const before=canonicalTaskRecurrenceV1(JSON.parse(r.previousRuleJson));
      if(!before||JSON.stringify(before)!==r.previousRuleJson||recurringRuleProofV1(roomId,root,before)!==r.previousRuleDigest)return null;
      const rootEvent=source&&event(source,uid,op,r.committedAt);if(source&&!rootEvent)return null;
      if(r.selectedId===root){if(r.selectedRevision!==r.revision)return null;}
      else{
        const selected=own(survivors,r.selectedId)?survivors[r.selectedId]:null,row=selected?.row;
        if(!record(selected)||!record(row)||row.id!==r.selectedId||!revision(selected.revision)||selected.revision>row.revision||r.selectedRevision>selected.revision||!stamp(row.createdAt)||row.createdAt>r.committedAt)return null;
        const selectedEvent=event(row,uid,op,r.committedAt);if(!selectedEvent||rootEvent&&selectedEvent.author!==rootEvent.author)return null;
      }
      archive.push({uid,op,receiptDigest:hash(canonical(r))});previousAt=r.committedAt;
    }
    return archive;
  }catch{return null;}
}
