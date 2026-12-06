// Receipt binding for an already reviewed stopped suffix. This module checks
// consistency only; the caller must verify historical topology and authority.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const ledgers=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits','recurringStoppedSuffixV1']);
function expectedReceipt(room,intent,scope){
  if(!record(room)||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId)||!exact(intent,['kind','taskKey','expectedRevision','requestId','scope','confirmation'])||intent.kind!=='recurring-stop-delete'||intent.scope!=='following'||!key(intent.taskKey)||!revision(intent.expectedRevision)||!revision(intent.expectedRevision+1)||!safeKey(intent.requestId)||!digest(intent.confirmation))return null;
  if(scanStagedRoom(room).status!=='ok')return null;
  const {uid,roomId}=scope,{taskKey,requestId,expectedRevision}=intent,ops=room.operations,shared=room.shared;
  if(!record(ops)||own(ops,'recurringMiddleRemovalsV1')||!record(shared)||!record(shared.tasks)||!record(ops.taskLifecycleWrites)||!record(ops.taskLifecycleTombstones))return null;
  const writes=own(ops.taskLifecycleWrites,uid)?ops.taskLifecycleWrites[uid]:{},starts=own(shared,'taskStarts')?shared.taskStarts:{},ledger=ops.recurringStoppedSuffixV1;
  if(!record(writes)||!record(starts)||!exact(ledger,[uid])||!exact(ledger[uid],[requestId]))return null;
  const proof=ledger[uid][requestId];
  if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','stopAfterId','consumedCount','removed','edges','survivors','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!key(proof.root)||!key(proof.stopAfterId)||!own(shared.tasks,proof.root)||!own(shared.tasks,proof.stopAfterId)||shared.tasks[proof.stopAfterId]?.nextRecurringTaskId!==''||!digest(proof.proofDigest)||!Array.isArray(proof.removed)||!proof.removed.length||!Array.isArray(proof.survivors)||!proof.survivors.length||proof.removed.length+proof.survivors.length>500||proof.consumedCount!==proof.removed.length+proof.survivors.length-1||proof.removed[0]?.id!==taskKey||proof.removed[0]?.revision!==expectedRevision+1||proof.survivors[0]?.id!==proof.root||proof.survivors.at(-1)?.id!==proof.stopAfterId)return null;
  const targets=new Set(),deleted=[];
  for(const slot of proof.removed){
    if(!record(slot)||!key(slot.id)||!revision(slot.revision)||targets.has(slot.id)||own(shared.tasks,slot.id)||own(starts,slot.id)||!own(ops.taskLifecycleTombstones,slot.id)||ops.taskLifecycleTombstones[slot.id]!==slot.revision)return null;
    targets.add(slot.id);deleted.push({id:slot.id,revision:slot.revision});
  }
  const long=[...targets].filter(id=>id.length>=32);
  const scan=scanStagedRoom(room,(value,path)=>!(path[0]==='operations'&&ledgers.has(path[1]))&&typeof value==='string'&&(targets.has(value)||long.some(id=>value.includes(id))));
  if(scan.status!=='ok'||scan.found)return null;
  const {proofDigest,...body}=proof;if(hash(['recurring-stopped-suffix-v1',body])!==proofDigest)return null;
  return {writes,receipt:{kind:intent.kind,taskKey,revision:expectedRevision+1,digest:hash(['recurring-stop-delete-receipt-v1',roomId,uid,intent,proofDigest]),authorUid:uid,committedAt:proof.committedAt,rootId:proof.root,stopAfterId:proof.stopAfterId,deleted,proofDigest,confirmation:intent.confirmation}};
}
export function prepareRecurringStoppedReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope);return expected&&!own(expected.writes,intent.requestId)?expected.receipt:null;}catch{return null;}
}
export function verifyRecurringStoppedReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope);return expected&&own(expected.writes,intent.requestId)&&isDeepStrictEqual(expected.writes[intent.requestId],expected.receipt)?expected.receipt:null;}catch{return null;}
}
export function locateCommittedRecurringStopV1(room,roomId,rootId){
  try{
    if(!safeKey(roomId)||!key(rootId)||scanStagedRoom(room).status!=='ok')return null;
    const ops=room.operations,ledger=ops?.recurringStoppedSuffixV1;
    if(!record(ledger)||Reflect.ownKeys(ledger).length!==1)return null;
    const [uid]=Object.keys(ledger);if(!safeKey(uid)||!record(ledger[uid])||Reflect.ownKeys(ledger[uid]).length!==1)return null;
    const [requestId]=Object.keys(ledger[uid]);if(!safeKey(requestId))return null;
    const proof=ledger[uid][requestId],receipt=ops.taskLifecycleWrites?.[uid]?.[requestId],first=proof?.removed?.[0];
    if(!record(proof)||proof.root!==rootId||!record(receipt)||!record(first))return null;
    const intent={kind:'recurring-stop-delete',taskKey:first.id,expectedRevision:first.revision-1,requestId,scope:'following',confirmation:receipt.confirmation};
    const verified=verifyRecurringStoppedReceiptV1(room,intent,{uid,roomId});
    return verified?{uid,requestId,stopAfterId:verified.stopAfterId,committedAt:verified.committedAt}:null;
  }catch{return null;}
}
