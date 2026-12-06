// Confirmation binding for a reviewed tail-skip candidate. The caller must
// establish current authority and validate the original and historical series.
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
const ledgers=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits','recurringTailSkipsV1']);
function expectedReceipt(room,intent,scope){
  if(!record(room)||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId)||!exact(intent,['kind','taskKey','expectedRevision','requestId','scope','confirmation'])||intent.kind!=='recurring-tail-delete'||intent.scope!=='one'||!key(intent.taskKey)||!revision(intent.expectedRevision)||!revision(intent.expectedRevision+1)||!safeKey(intent.requestId)||!digest(intent.confirmation)||scanStagedRoom(room).status!=='ok')return null;
  const {uid,roomId}=scope,{taskKey,requestId,expectedRevision}=intent,ops=room.operations,shared=room.shared;
  if(!record(ops)||own(ops,'recurringMiddleRemovalsV1')||own(ops,'recurringStoppedSuffixV1')||!record(shared)||!record(shared.tasks)||!record(ops.taskLifecycleWrites)||!record(ops.taskLifecycleTombstones))return null;
  const writes=own(ops.taskLifecycleWrites,uid)?ops.taskLifecycleWrites[uid]:{},starts=own(shared,'taskStarts')?shared.taskStarts:{},ledger=ops.recurringTailSkipsV1;
  if(!record(writes)||!record(starts)||!exact(ledger,[uid])||!exact(ledger[uid],[requestId])||own(shared.tasks,taskKey)||own(starts,taskKey)||!own(ops.taskLifecycleTombstones,taskKey)||ops.taskLifecycleTombstones[taskKey]!==expectedRevision+1)return null;
  const proof=ledger[uid][requestId];
  if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','mode','removed','consumedCount','edge','survivors','replacement','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!key(proof.root)||proof.root===taskKey||!own(shared.tasks,proof.root)||!digest(proof.proofDigest)||!record(proof.removed)||proof.removed.id!==taskKey||proof.removed.revision!==expectedRevision+1||!key(proof.removed.parentId)||!own(shared.tasks,proof.removed.parentId)||!Array.isArray(proof.survivors)||!proof.survivors.length||proof.survivors.length>=500||proof.survivors[0]?.id!==proof.root||proof.survivors.at(-1)?.id!==proof.removed.parentId||proof.consumedCount!==proof.survivors.length||proof.removed.generatedCount!==proof.consumedCount)return null;
  const replacement=proof.replacement,parent=shared.tasks[proof.removed.parentId];
  if(proof.mode==='replace-tail'){
    if(!record(replacement)||!key(replacement.id)||replacement.id===taskKey||typeof replacement.date!=='string'||replacement.id!=='rec-'+proof.root+'-'+replacement.date||replacement.generatedCount!==proof.consumedCount+1||!own(shared.tasks,replacement.id)||own(ops.taskLifecycleTombstones,replacement.id)||parent.nextRecurringTaskId!==replacement.id)return null;
    const child=shared.tasks[replacement.id];if(!record(child)||child.id!==replacement.id||child.recurringParentId!==parent.id||child.recurrenceRule?.seriesId!==proof.root||child.recurrenceRule?.occurrenceDate!==replacement.date)return null;
  }else if(proof.mode!=='exhausted'||replacement!==null||parent.nextRecurringTaskId!=='')return null;
  const scan=scanStagedRoom(room,(v,path)=>!(path[0]==='operations'&&ledgers.has(path[1]))&&typeof v==='string'&&(v===taskKey||taskKey.length>=32&&v.includes(taskKey)));
  if(scan.status!=='ok'||scan.found)return null;
  const {proofDigest,...body}=proof;if(hash(['recurring-tail-skip-v1',body])!==proofDigest)return null;
  return {writes,receipt:{kind:intent.kind,taskKey,revision:expectedRevision+1,digest:hash(['recurring-tail-delete-receipt-v1',roomId,uid,intent,proofDigest]),authorUid:uid,committedAt:proof.committedAt,rootId:proof.root,proofDigest,confirmation:intent.confirmation,successorId:replacement?.id??'',successorDate:replacement?.date??''}};
}
export function prepareRecurringTailReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope);return expected&&!own(expected.writes,intent.requestId)?expected.receipt:null;}catch{return null;}
}
export function verifyRecurringTailReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope);return expected&&own(expected.writes,intent.requestId)&&isDeepStrictEqual(expected.writes[intent.requestId],expected.receipt)?expected.receipt:null;}catch{return null;}
}
export function locateCommittedRecurringTailSkipV1(room,roomId,rootId){
  try{
    if(!safeKey(roomId)||!key(rootId)||scanStagedRoom(room).status!=='ok')return null;
    const ops=room.operations,ledger=ops?.recurringTailSkipsV1;
    if(!record(ledger)||Reflect.ownKeys(ledger).length!==1)return null;
    const [uid]=Object.keys(ledger);if(!safeKey(uid)||!record(ledger[uid])||Reflect.ownKeys(ledger[uid]).length!==1)return null;
    const [requestId]=Object.keys(ledger[uid]);if(!safeKey(requestId))return null;
    const proof=ledger[uid][requestId],receipt=ops.taskLifecycleWrites?.[uid]?.[requestId];
    if(!record(proof)||proof.root!==rootId||!record(receipt)||!record(proof.removed))return null;
    const intent={kind:'recurring-tail-delete',taskKey:proof.removed.id,expectedRevision:proof.removed.revision-1,requestId,scope:'one',confirmation:receipt.confirmation};
    const verified=verifyRecurringTailReceiptV1(room,intent,{uid,roomId});
    return verified?{uid,requestId,removedId:verified.taskKey,committedAt:verified.committedAt}:null;
  }catch{return null;}
}
