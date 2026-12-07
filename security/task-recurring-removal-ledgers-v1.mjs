// Shared envelope index for the four existing partial-removal ledgers.
// Keep one operation per series until repeated-removal history is supported.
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
// Permit precisely the selected pending candidate during pre-commit review.
// Every other operation must already have its own bound lifecycle receipt.
function index(ops,roomId,pending=null){
  if(!record(ops)||!safeKey(roomId)||scanStagedRoom(ops).status!=='ok')return null;
  const writes=map(ops,'taskLifecycleWrites');if(!writes)return null;
  const roots=new Map(),locators=new Set();
  for(const ledger of Object.keys(types)){
    if(!own(ops,ledger))continue;
    const entries=ops[ledger];if(!record(entries)||!Object.keys(entries).length)return null;
    for(const [uid,requests] of Object.entries(entries)){
      if(!safeKey(uid)||!record(requests)||!Object.keys(requests).length)return null;
      for(const [requestId,proof] of Object.entries(requests)){
        if(roots.size>=500||!safeKey(requestId)||!validEnvelope(proof,ledger,roomId,uid,requestId)||roots.has(proof.root)||locators.has(uid+'/'+requestId))return null;
        const entry={ledger,uid,requestId,proof};
        if(!sameLocator(pending,entry)&&!boundReceipt(writes,entry))return null;
        roots.set(proof.root,entry);locators.add(uid+'/'+requestId);
      }
    }
  }
  return roots;
}
export function appendRecurringRemovalProofV1(ops,ledger,proof){
  try{
    if(!own(types,ledger)||!record(proof)||!safeKey(proof.uid)||!safeKey(proof.requestId))return null;
    const {roomId,uid,requestId}=proof,roots=index(ops,roomId);
    if(!roots||roots.size>=500||roots.has(proof.root)||!validEnvelope(proof,ledger,roomId,uid,requestId))return null;
    const writes=map(map(ops,'taskLifecycleWrites'),uid);if(!writes||own(writes,requestId))return null;
    const entries=map(ops,ledger),requests=map(entries,uid);if(!requests||own(requests,requestId))return null;
    const candidate={...ops,[ledger]:{...entries,[uid]:{...requests,[requestId]:proof}}};
    return index(candidate,roomId,{ledger,uid,requestId})?candidate:null;
  }catch{return null;}
}
export function readRecurringRemovalProofV1(ops,roomId,ledger,uid,requestId){
  try{
    if(!own(types,ledger)||!safeKey(uid)||!safeKey(requestId))return null;
    const roots=index(ops,roomId,{ledger,uid,requestId});if(!roots)return null;
    for(const entry of roots.values())if(sameLocator({ledger,uid,requestId},entry))return entry.proof;
    return null;
  }catch{return null;}
}
export function locateRecurringRemovalProofV1(ops,roomId,ledger,root){
  try{
    if(!own(types,ledger)||!key(root))return null;
    const entry=index(ops,roomId)?.get(root);
    return entry?.ledger===ledger?{uid:entry.uid,requestId:entry.requestId,proof:entry.proof}:null;
  }catch{return null;}
}
// Do not exempt the entire ledger once it may contain another series.
export function isRecurringRemovalProofPathV1(path,ledger,uid,requestId){
  return path.length>=4&&path[0]==='operations'&&path[1]===ledger&&path[2]===uid&&path[3]===requestId;
}
