// Receipt consistency only. Callers MUST establish current authority and use
// the composed historical series reviewer before accepting a deletion/replay.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {readRecurringRemovalProofV1,locateRecurringRemovalProofV1,isRecurringRemovalProofPathV1,readRecurringRemovalHistoryV1,readRecurringRemovalCandidateHistoryV1} from './task-recurring-removal-ledgers-v1.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historicalLedgers=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits']);
function expectedReceipt(room,intent,scope,chained=false,pending=false){
  if(!record(room)||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId)||!exact(intent,['kind','taskKey','expectedRevision','requestId','scope','confirmation'])||intent.kind!=='recurring-middle-delete'||intent.scope!=='one'||!key(intent.taskKey)||!revision(intent.expectedRevision+1)||!revision(intent.expectedRevision)||!safeKey(intent.requestId)||!digest(intent.confirmation))return null;
  const {uid,roomId}=scope,{taskKey,requestId,expectedRevision}=intent,ops=room.operations,shared=room.shared;
  if(!record(ops)||!record(shared)||!record(shared.tasks)||!record(ops.taskLifecycleWrites)||!record(ops.taskLifecycleTombstones))return null;
  const writes=own(ops.taskLifecycleWrites,uid)?ops.taskLifecycleWrites[uid]:{};
  const starts=own(shared,'taskStarts')?shared.taskStarts:{};
  if(!record(writes)||!record(starts)||own(shared.tasks,taskKey)||own(starts,taskKey)||!own(ops.taskLifecycleTombstones,taskKey)||ops.taskLifecycleTombstones[taskKey]!==expectedRevision+1)return null;
  let proof,history=[];
  if(chained){
    const root=ops.recurringMiddleRemovalsV1?.[uid]?.[requestId]?.root;
    history=pending?readRecurringRemovalCandidateHistoryV1(ops,roomId,root,uid,requestId):readRecurringRemovalHistoryV1(ops,roomId,root);
    if(!history||history.some(e=>e.ledger!=='recurringMiddleRemovalsV1'))return null;
    proof=history.find(e=>e.uid===uid&&e.requestId===requestId)?.proof;
  }else proof=readRecurringRemovalProofV1(ops,roomId,'recurringMiddleRemovalsV1',uid,requestId);
  if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','removed','consumedCount','edges','survivors','proofDigest',...(chained&&own(proof??{},'previousProofDigest')?['previousProofDigest','removedBefore','priorReceiptDigest']:[])])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!key(proof.root)||proof.root===taskKey||!own(shared.tasks,proof.root)||!record(proof.removed)||proof.removed.id!==taskKey||proof.removed.revision!==expectedRevision+1||!digest(proof.proofDigest))return null;
  // The same bounded traversal checks keys as well as string values. Only
  // the historical ledgers already excluded by source review, and the
  // exact selected removal proof, are exempt from reference matching.
  const scan=scanStagedRoom(room,(value,path)=>!(path[0]==='operations'&&historicalLedgers.has(path[1]))&&!isRecurringRemovalProofPathV1(path,'recurringMiddleRemovalsV1',uid,requestId)&&!history.some(e=>isRecurringRemovalProofPathV1(path,e.ledger,e.uid,e.requestId))&&typeof value==='string'&&(value===taskKey||taskKey.length>=32&&value.includes(taskKey)));
  if(scan.status!=='ok'||scan.found)return null;
  const {proofDigest,...body}=proof;
  if(hash(['recurring-middle-removal-v1',body])!==proofDigest)return null;
  return {writes,receipt:{kind:intent.kind,taskKey,revision:expectedRevision+1,digest:hash(['recurring-middle-delete-receipt-v1',roomId,uid,intent,proofDigest]),authorUid:uid,committedAt:proof.committedAt,rootId:proof.root,proofDigest,confirmation:intent.confirmation}};
}
export function prepareRecurringMiddleDeletionReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope);return expected&&!own(expected.writes,intent.requestId)?expected.receipt:null;}catch{return null;}
}
export function verifyRecurringMiddleDeletionReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope);return expected&&own(expected.writes,intent.requestId)&&isDeepStrictEqual(expected.writes[intent.requestId],expected.receipt)?expected.receipt:null;}catch{return null;}
}
// Explicit chain-aware receipt consistency; callers must review the entire
// historical topology before accepting either result.
export function prepareRecurringMiddleHistoryDeletionReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope,true,true);return expected&&!own(expected.writes,intent.requestId)?expected.receipt:null;}catch{return null;}
}
export function verifyRecurringMiddleHistoryDeletionReceiptV1(room,intent,scope){
  try{const expected=expectedReceipt(room,intent,scope,true);return expected&&own(expected.writes,intent.requestId)&&isDeepStrictEqual(expected.writes[intent.requestId],expected.receipt)?expected.receipt:null;}catch{return null;}
}
// Locate persisted evidence for a later trusted operation. This validates
// the deletion receipt, not the series or the current caller's authority.
export function locateCommittedRecurringMiddleRemovalV1(room,roomId,rootId){
  try{
    if(!safeKey(roomId)||!key(rootId)||scanStagedRoom(room).status!=='ok')return null;
    const ops=room.operations,located=locateRecurringRemovalProofV1(ops,roomId,'recurringMiddleRemovalsV1',rootId);
    if(!located)return null;
    const {uid,requestId,proof}=located,receipt=ops.taskLifecycleWrites?.[uid]?.[requestId];
    if(!record(proof)||proof.root!==rootId||!record(receipt)||!record(proof.removed))return null;
    const intent={kind:'recurring-middle-delete',taskKey:proof.removed.id,expectedRevision:proof.removed.revision-1,requestId,scope:'one',confirmation:receipt.confirmation};
    const verified=verifyRecurringMiddleDeletionReceiptV1(room,intent,{uid,roomId});
    return verified?{uid,requestId,removedId:verified.taskKey,committedAt:verified.committedAt}:null;
  }catch{return null;}
}
