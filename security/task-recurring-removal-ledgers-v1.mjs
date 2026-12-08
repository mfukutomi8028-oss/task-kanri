// Shared envelope index for the four existing partial-removal ledgers.
// Legacy callers retain a single-removal view; chained middle-removal evidence
// is staged separately until the composed topology and lifecycle can consume it.
// This is consistency checking, not authorization or a topology reviewer.
import {createHash} from 'node:crypto';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
const types={recurringMiddleRemovalsV1:['recurring-middle-removal-v1','recurring-middle-delete','one'],recurringStoppedSuffixV1:['recurring-stopped-suffix-v1','recurring-stop-delete','following'],recurringTailSkipsV1:['recurring-tail-skip-v1','recurring-tail-delete','one'],recurringRootRemovalsV1:['recurring-root-removal-v1','recurring-root-delete','one']};
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const map=(v,k)=>own(v,k)?record(v[k])?v[k]:null:{};
const sameLocator=(a,b)=>a?.ledger===b.ledger&&a.uid===b.uid&&a.requestId===b.requestId;
function validEnvelope(p,ledger,roomId,uid,requestId){
  if(!record(p)||p.version!==1||p.roomId!==roomId||p.uid!==uid||p.requestId!==requestId||!key(p.root)||!stamp(p.committedAt)||!digest(p.proofDigest))return false;
  const slot=ledger==='recurringStoppedSuffixV1'?(Array.isArray(p.removed)?p.removed[0]:null):p.removed;
  if(!record(slot)||!key(slot.id)||!Number.isSafeInteger(slot.revision)||slot.revision<2||slot.revision>=Number.MAX_SAFE_INTEGER)return false;
  if(ledger==='recurringRootRemovalsV1'?slot.id!==p.root:slot.id===p.root)return false;
  const {proofDigest,...body}=p;return proofDigest===hash([types[ledger][0],body]);
}
function boundReceipt(writes,entry){
  const {ledger,uid,requestId,proof:p}=entry,[,kind,scope]=types[ledger];
  const entries=map(writes,uid),r=entries&&own(entries,requestId)?entries[requestId]:null;
  const slot=ledger==='recurringStoppedSuffixV1'?p.removed[0]:p.removed;
  if(!record(r)||r.kind!==kind||r.taskKey!==slot.id||r.revision!==slot.revision||r.authorUid!==uid||r.committedAt!==p.committedAt||r.rootId!==p.root||r.proofDigest!==p.proofDigest||!digest(r.confirmation))return false;
  const intent={kind,taskKey:slot.id,expectedRevision:slot.revision-1,requestId,scope,confirmation:r.confirmation};
  return r.digest===hash([kind+'-receipt-v1',p.roomId,uid,intent,p.proofDigest]);
}
// Resolve order by the explicit predecessor digest, not by UID, request ID
// or clock order. A chain is not proof that the removed topology was valid.
function orderSeries(entries){
  if(entries.length===1)return own(entries[0].proof,'previousProofDigest')?null:entries;
  if(entries.some(e=>e.ledger!=='recurringMiddleRemovalsV1'))return null;
  let first=null;const next=new Map(),digests=new Set(),removed=new Set();
  for(const entry of entries){
    const p=entry.proof,slot=p.removed;
    if(digests.has(p.proofDigest)||removed.has(slot.id)||!Number.isSafeInteger(p.consumedCount)||p.consumedCount<2||p.consumedCount>499||!Number.isSafeInteger(slot.generatedCount)||slot.generatedCount<2||slot.generatedCount>p.consumedCount)return null;
    digests.add(p.proofDigest);removed.add(slot.id);
    if(!own(p,'previousProofDigest')){if(first)return null;first=entry;}
    else{if(!digest(p.previousProofDigest)||next.has(p.previousProofDigest))return null;next.set(p.previousProofDigest,entry);}
  }
  if(!first)return null;
  const ordered=[],visited=new Set();let current=first,priorAt=0,priorCount=0;
  while(current){
    const p=current.proof;
    if(visited.has(p.proofDigest)||p.committedAt<priorAt||p.consumedCount<priorCount||p.consumedCount<ordered.length+2)return null;
    ordered.push(current);visited.add(p.proofDigest);priorAt=p.committedAt;priorCount=p.consumedCount;current=next.get(p.proofDigest);
  }
  return ordered.length===entries.length?ordered:null;
}
// Permit precisely the selected pending candidate during pre-commit review.
// Every other operation must already have its own bound lifecycle receipt.
function index(ops,roomId,pending=null){
  if(!record(ops)||!safeKey(roomId)||scanStagedRoom(ops).status!=='ok')return null;
  const writes=map(ops,'taskLifecycleWrites');if(!writes)return null;
  const roots=new Map(),locators=new Map();let uncommitted=null;
  for(const ledger of Object.keys(types)){
    if(!own(ops,ledger))continue;
    const entries=ops[ledger];if(!record(entries)||!Object.keys(entries).length)return null;
    for(const [uid,requests] of Object.entries(entries)){
      if(!safeKey(uid)||!record(requests)||!Object.keys(requests).length)return null;
      for(const [requestId,proof] of Object.entries(requests)){
        if(locators.size>=500||!safeKey(requestId)||!validEnvelope(proof,ledger,roomId,uid,requestId)||locators.has(uid+'/'+requestId))return null;
        const entry={ledger,uid,requestId,proof},receipts=map(writes,uid);
        if(!receipts)return null;
        if(!own(receipts,requestId)&&sameLocator(pending,entry))uncommitted=entry;
        else if(!boundReceipt(writes,entry))return null;
        const group=roots.get(proof.root)??[];group.push(entry);roots.set(proof.root,group);locators.set(uid+'/'+requestId,entry);
      }
    }
  }
  // A committed partial-deletion receipt without its proof is not an empty
  // history. In particular, dropping the last proof must not truncate a chain.
  const kinds=new Set(Object.values(types).map(([,kind])=>kind));
  for(const [uid,receipts] of Object.entries(writes)){
    if(!safeKey(uid)||!record(receipts))return null;
    for(const [op,r] of Object.entries(receipts))if(kinds.has(r?.kind)&&(!locators.has(uid+'/'+op)||!boundReceipt(writes,locators.get(uid+'/'+op))))return null;
  }
  for(const [root,entries] of roots){
    const ordered=orderSeries(entries);if(!ordered||uncommitted?.proof.root===root&&!sameLocator(uncommitted,ordered.at(-1)))return null;
    roots.set(root,ordered);
  }
  return roots;
}
function appendProof(ops,ledger,proof,chained){
  if(!own(types,ledger)||!record(proof)||!safeKey(proof.uid)||!safeKey(proof.requestId))return null;
  const {roomId,uid,requestId}=proof,roots=index(ops,roomId);
  if(!roots||!validEnvelope(proof,ledger,roomId,uid,requestId))return null;
  const prior=roots.get(proof.root);
  if(chained){
    if(!prior||ledger!=='recurringMiddleRemovalsV1'||prior.some(e=>e.ledger!==ledger)||proof.previousProofDigest!==prior.at(-1).proof.proofDigest)return null;
  }else if(prior||own(proof,'previousProofDigest'))return null;
  const writes=map(map(ops,'taskLifecycleWrites'),uid);if(!writes||own(writes,requestId))return null;
  const entries=map(ops,ledger),requests=map(entries,uid);if(!requests||own(requests,requestId))return null;
  const candidate={...ops,[ledger]:{...entries,[uid]:{...requests,[requestId]:proof}}};
  return index(candidate,roomId,{ledger,uid,requestId})?candidate:null;
}
export function appendRecurringRemovalProofV1(ops,ledger,proof){
  try{return appendProof(ops,ledger,proof,false);}catch{return null;}
}
// Explicit draft-only append. The old builders cannot create or authorize
// a chained removal until their historical topology reviewers are extended.
export function appendRecurringMiddleHistoryProofV1(ops,proof){
  try{return appendProof(ops,'recurringMiddleRemovalsV1',proof,true);}catch{return null;}
}
export function readRecurringRemovalHistoryV1(ops,roomId,root){
  try{return key(root)?index(ops,roomId)?.get(root)??null:null;}catch{return null;}
}
// Candidate-only view: the selected pending operation must be the chain head.
export function readRecurringRemovalCandidateHistoryV1(ops,roomId,root,uid,requestId){
  try{
    if(!key(root)||!safeKey(uid)||!safeKey(requestId))return null;
    const pending={ledger:'recurringMiddleRemovalsV1',uid,requestId};
    const group=index(ops,roomId,pending)?.get(root);
    return group&&sameLocator(pending,group.at(-1))?group:null;
  }catch{return null;}
}
export function readRecurringRemovalProofV1(ops,roomId,ledger,uid,requestId){
  try{
    if(!own(types,ledger)||!safeKey(uid)||!safeKey(requestId))return null;
    const roots=index(ops,roomId,{ledger,uid,requestId});if(!roots)return null;
    for(const group of roots.values())if(group.length===1&&sameLocator({ledger,uid,requestId},group[0]))return group[0].proof;
    return null;
  }catch{return null;}
}
export function locateRecurringRemovalProofV1(ops,roomId,ledger,root){
  try{
    if(!own(types,ledger)||!key(root))return null;
    const group=index(ops,roomId)?.get(root),entry=group?.length===1?group[0]:null;
    return entry?.ledger===ledger?{uid:entry.uid,requestId:entry.requestId,proof:entry.proof}:null;
  }catch{return null;}
}
// Do not exempt the entire ledger once it may contain another series.
export function isRecurringRemovalProofPathV1(path,ledger,uid,requestId){
  return path.length>=4&&path[0]==='operations'&&path[1]===ledger&&path[2]===uid&&path[3]===requestId;
}

// Choose the internal lifecycle path from committed evidence only. A missing
// history on a valid index is different from an invalid or incomplete index.
// This classification never substitutes for the selected topology reviewer.
export function readRecurringLifecycleModeV1(ops,roomId,root){
  try{
    if(!key(root))return null;
    const roots=index(ops,roomId);if(!roots)return null;
    const entries=roots.get(root);
    if(!entries)return 'original';
    if(entries.length>1)return entries.every(entry=>entry.ledger==='recurringMiddleRemovalsV1')?'repeated':null;
    switch(entries[0]?.ledger){
      case 'recurringMiddleRemovalsV1':return 'middle';
      case 'recurringStoppedSuffixV1':return 'stopped';
      case 'recurringTailSkipsV1':return 'tail';
      case 'recurringRootRemovalsV1':return 'root';
      default:return null;
    }
  }catch{return null;}
}
