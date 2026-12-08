// Internal recurring-series mutation planners. These require an authoritative
// room snapshot and verified actor; they are not registered as public routes.
import {createHash} from 'node:crypto';
import {recurringDeleteKindV1,selectRecurringDeleteModeV1} from './task-recurring-delete-dispatch-v1.mjs';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {canonicalTaskRecurrenceV1} from './task-recurrence-create-v1.mjs';
import {nextTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {planRecurringRemovalProofV1} from './task-recurring-removal-proof-v1.mjs';
import {buildRecurringMiddleRemovalV1} from './task-recurring-middle-removal-v1.mjs';
import {buildRecurringMiddleHistoryRemovalV1,reviewRecurringMiddleHistoryStateV1} from './task-recurring-middle-history-v1.mjs';
import {buildRecurringStoppedSuffixV1} from './task-recurring-stopped-suffix-v1.mjs';
import {buildRecurringTailSkipV1} from './task-recurring-tail-skip-v1.mjs';
import {buildRecurringRootRemovalV1,prepareRecurringRootRemovalReceiptV1,verifyRecurringRootRemovalReceiptV1} from './task-recurring-root-removal-v1.mjs';
import {prepareRecurringTailReceiptV1,verifyRecurringTailReceiptV1} from './task-recurring-tail-receipt-v1.mjs';
import {prepareRecurringStoppedReceiptV1,verifyRecurringStoppedReceiptV1} from './task-recurring-stopped-receipt-v1.mjs';
import {prepareRecurringMiddleDeletionReceiptV1,verifyRecurringMiddleDeletionReceiptV1,prepareRecurringMiddleHistoryDeletionReceiptV1,verifyRecurringMiddleHistoryDeletionReceiptV1} from './task-recurring-middle-receipt-v1.mjs';
import {reviewRecurringTaskSeriesV1,reviewRecurringTaskSeriesAfterMiddleRemovalV1,reviewRecurringTaskSeriesAfterStopV1,reviewRecurringTaskSeriesAfterTailSkipV1,reviewRecurringTaskSeriesAfterRootRemovalV1,recurringRuleProofV1} from './staged-recurring-task-generation-v1.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';
import {recurringScopeTargetsV1,recurringRuleChangeKindV1,recurringScopeConfirmationV1,reviewRecurringDeleteReferencesV1,buildRecurringRuleRowsV1,buildFullRecurringDeleteV1} from './task-recurring-scope-v1.mjs';

const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const core=['kind','taskKey','expectedRevision','requestId'];
const receiptCore=['kind','taskKey','revision','digest','authorUid','committedAt'];
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v===v.trim()&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(v);
const validIntent=(v,kind,write)=>exact(v,[...core,kind==='recurring-rule-update'?'repeat':'scope',...(write?['confirmation']:[])])&&v.kind===kind&&key(v.taskKey)&&revision(v.expectedRevision)&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&safeKey(v.requestId)&&(!write||digest(v.confirmation))&&(kind==='recurring-rule-update'?canonicalTaskRecurrenceV1(v.repeat)!==null:['one','following','all'].includes(v.scope));
const plainIntent=v=>({kind:v.kind,taskKey:v.taskKey,expectedRevision:v.expectedRevision,requestId:v.requestId,...(v.kind==='recurring-rule-update'?{repeat:canonicalTaskRecurrenceV1(v.repeat)}:{scope:v.scope})});
const commandDigest=(scope,intent)=>hash(['recurring-scope-write-v1',scope.roomId,scope.uid,plainIntent(intent),intent.confirmation]);
const unavailable=()=>({status:'unreviewed'});

function authorized(room,trusted){
  if(!record(room)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now)||scanStagedRoom(room).status!=='ok')return null;
  const {uid,roomId,now}=trusted,members=room.access?.members,identities=room.internal?.identities;
  if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return null;
  const operations=room.operations,allWrites=operations?.taskLifecycleWrites;
  if(!record(operations)||!record(allWrites))return null;
  const writes=map(allWrites,uid);if(!writes)return null;
  return {scope:{uid,roomId,role:members[uid],displayName:identities[uid].displayName,canWriteShared:true},now,operations,allWrites,writes};
}
function reviewTargets(room,intent,actor){
  const series=reviewRecurringTaskSeriesV1(room,intent.taskKey,actor.scope.roomId);
  return series&&room.shared.tasks[intent.taskKey].revision===intent.expectedRevision?series:null;
}
function prepareRule(room,intent,actor){
  const series=reviewTargets(room,intent,actor);if(!series)return null;
  const repeat=canonicalTaskRecurrenceV1(intent.repeat),changeKind=recurringRuleChangeKindV1(series,intent.taskKey,repeat);
  if(!changeKind)return null;
  const {scope,now}=actor,tasks=room.shared.tasks;
  const nextTasks=buildRecurringRuleRowsV1(tasks,series,repeat,{uid:scope.uid,requestId:intent.requestId,author:scope.displayName,now});
  if(!nextTasks||series.ids.some(id=>!inspectTaskEditContractV577(tasks[id],nextTasks[id],{taskKey:id,expectedRevision:tasks[id].revision}).candidateCompatible))return null;
  const next=nextTaskRecurrenceV1(nextTasks[intent.taskKey],now);
  if(!next||changeKind==='cadence'&&!next.date)return null;
  const effect={changeKind,affected:series.ids,nextDate:next.date};
  const confirmation=recurringScopeConfirmationV1(series,tasks,plainIntent(intent),scope,effect);
  const previousRuleDigest=recurringRuleProofV1(scope.roomId,series.root,series.repeat),recurrenceDigest=recurringRuleProofV1(scope.roomId,series.root,repeat);
  if(!confirmation||!previousRuleDigest||!recurrenceDigest||previousRuleDigest===recurrenceDigest)return null;
  return {series,nextTasks,confirmation,previousRuleDigest,recurrenceDigest,review:{status:'ready',changeKind,nextDate:next.date,affected:series.ids.map(id=>({id,title:tasks[id].title,revision:tasks[id].revision})),confirmation}};
}
export function reviewRecurringRuleUpdateV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-rule-update',false))return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    return prepareRule(room,intent,actor)?.review??unavailable();
  }catch{return unavailable();}
}
export function planRoomRecurringRuleUpdateV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-rule-update',true))return deny('invalid-intent');
    const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
    const {scope,now,operations,allWrites,writes}=actor,{requestId,taskKey,expectedRevision}=intent;
    const command=commandDigest(scope,intent);
    if(own(writes,requestId)){
      const receipt=writes[requestId],series=reviewRecurringTaskSeriesV1(room,taskKey,scope.roomId);
      if(!series||!exact(receipt,[...receiptCore,'selectedId','selectedRevision','previousRuleDigest','recurrenceDigest','previousRuleJson'])||receipt.kind!==intent.kind||receipt.taskKey!==series.root||receipt.selectedId!==taskKey||receipt.selectedRevision!==expectedRevision+1||receipt.authorUid!==scope.uid||receipt.digest!==command||receipt.recurrenceDigest!==recurringRuleProofV1(scope.roomId,series.root,intent.repeat)||!stamp(receipt.committedAt))return deny('request-id-reused');
      return {action:'replayed',taskKey,revision:receipt.selectedRevision};
    }
    const prepared=prepareRule(room,intent,actor);
    if(!prepared||prepared.confirmation!==intent.confirmation)return deny('stale-or-unreviewed-rule');
    const {series,nextTasks,previousRuleDigest,recurrenceDigest}=prepared;
    const receipt={kind:intent.kind,taskKey:series.root,revision:nextTasks[series.root].revision,digest:command,authorUid:scope.uid,committedAt:now,selectedId:taskKey,selectedRevision:nextTasks[taskKey].revision,previousRuleDigest,recurrenceDigest,previousRuleJson:JSON.stringify(series.repeat)};
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...operations,taskLifecycleWrites:{...allWrites,[scope.uid]:{...writes,[requestId]:receipt}}}};
    if(!reviewRecurringTaskSeriesV1(candidate,taskKey,scope.roomId))return deny('unreviewed-series');
    return {action:'commit',taskKey,revision:receipt.selectedRevision,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}
function prepareDeletion(room,intent,actor){
  const series=reviewTargets(room,intent,actor);if(!series)return null;
  const tasks=room.shared.tasks,ids=recurringScopeTargetsV1(series,intent.taskKey,intent.scope);
  if(!ids)return null;
  const references=reviewRecurringDeleteReferencesV1(room,series,ids);
  if(!references)return null;
  const next=intent.scope==='one'&&series.ids.at(-1)===intent.taskKey?nextTaskRecurrenceV1(tasks[intent.taskKey],actor.now):null;
  const topology=planRecurringRemovalProofV1(room,series,intent.taskKey,intent.scope,next);
  if(!topology||topology.removed.length!==ids.length||topology.removed.some((slot,index)=>slot.id!==ids[index]))return null;
  const continuationDate=topology.replacement?.date??'';
  // The existing deletion contract remains preview-only for a middle
  // removal. The explicit isolated command below owns its separate receipt.
  const middle=intent.scope==='one'&&!references.startIds.length&&!references.scheduleCount&&!references.otherReferenceCount?buildRecurringMiddleRemovalV1(room,series,topology,{...actor.scope,now:actor.now,requestId:intent.requestId}):null;
  const reviewedMiddle=middle?reviewRecurringTaskSeriesAfterMiddleRemovalV1(middle.candidate,series.root,actor.scope.roomId,actor.scope.uid,intent.requestId):null;
  const survivorProofReady=Boolean(reviewedMiddle&&reviewedMiddle.removedId===intent.taskKey&&reviewedMiddle.consumedCount===topology.consumedCount&&reviewedMiddle.ids.length===topology.survivorIds.length&&reviewedMiddle.ids.every((id,index)=>id===topology.survivorIds[index])&&[topology.removed[0].parentId,topology.removed[0].nextId].every(id=>inspectTaskEditContractV577(tasks[id],middle.candidate.shared.tasks[id],{taskKey:id,expectedRevision:tasks[id].revision}).candidateCompatible));
  const stopped=intent.scope==='following'&&topology.stopAfterId&&!references.startIds.length&&!references.scheduleCount&&!references.otherReferenceCount?buildRecurringStoppedSuffixV1(room,series,intent.taskKey,{...actor.scope,now:actor.now,requestId:intent.requestId}):null;
  const reviewedStop=stopped?reviewRecurringTaskSeriesAfterStopV1(stopped.candidate,series.root,actor.scope.roomId,actor.scope.uid,intent.requestId):null;
  const stopProofReady=Boolean(reviewedStop&&reviewedStop.stopAfterId===topology.stopAfterId&&reviewedStop.consumedCount===topology.consumedCount&&reviewedStop.ids.length===topology.survivorIds.length&&reviewedStop.ids.every((id,index)=>id===topology.survivorIds[index])&&inspectTaskEditContractV577(tasks[topology.stopAfterId],stopped.candidate.shared.tasks[topology.stopAfterId],{taskKey:topology.stopAfterId,expectedRevision:tasks[topology.stopAfterId].revision}).candidateCompatible);
  const tailSkip=intent.scope==='one'&&['replace-tail','exhausted'].includes(topology.mode)&&!topology.requiresRootProof&&topology.survivorIds.length&&!references.startIds.length&&!references.scheduleCount&&!references.otherReferenceCount?buildRecurringTailSkipV1(room,series,intent.taskKey,{...actor.scope,now:actor.now,requestId:intent.requestId}):null;
  const reviewedTail=tailSkip?reviewRecurringTaskSeriesAfterTailSkipV1(tailSkip.candidate,series.root,actor.scope.roomId,actor.scope.uid,intent.requestId):null;
  const tailProofReady=Boolean(reviewedTail&&reviewedTail.removedId===intent.taskKey&&reviewedTail.consumedCount===(tailSkip.proof.replacement?.generatedCount??topology.consumedCount)&&inspectTaskEditContractV577(tasks[tailSkip.proof.removed.parentId],tailSkip.candidate.shared.tasks[tailSkip.proof.removed.parentId],{taskKey:tailSkip.proof.removed.parentId,expectedRevision:tasks[tailSkip.proof.removed.parentId].revision}).candidateCompatible);
  const rootRemoval=intent.scope==='one'&&['keep-existing','replace-tail'].includes(topology.mode)&&topology.requiresRootProof&&!references.startIds.length&&!references.scheduleCount&&!references.otherReferenceCount?buildRecurringRootRemovalV1(room,series,intent.taskKey,{...actor.scope,now:actor.now,requestId:intent.requestId}):null;
  const firstSurvivor=topology.survivorIds[0];
  const reviewedRoot=rootRemoval?reviewRecurringTaskSeriesAfterRootRemovalV1(rootRemoval.candidate,rootRemoval.proof.replacement?.id??firstSurvivor,actor.scope.roomId,actor.scope.uid,intent.requestId):null;
  const rootProofReady=Boolean(reviewedRoot&&reviewedRoot.removedId===intent.taskKey&&(rootRemoval.proof.replacement?rootRemoval.proof.replacement.id===topology.replacement?.id&&rootRemoval.proof.replacement.generatedCount===topology.replacement?.generatedCount:inspectTaskEditContractV577(tasks[firstSurvivor],rootRemoval.candidate.shared.tasks[firstSurvivor],{taskKey:firstSurvivor,expectedRevision:tasks[firstSurvivor].revision}).candidateCompatible));
  // Only whole-series deletion without unresolved dependencies is writable
  // in this checkpoint. Never truncate a series or silently lose successors.
  const candidate=continuationDate?null:buildFullRecurringDeleteV1(room,series,ids);
  const effect={ids,continuationDate,references,starts:references.startIds.map(id=>[id,room.shared.taskStarts[id]])};
  const confirmation=candidate?recurringScopeConfirmationV1(series,tasks,plainIntent(intent),actor.scope,effect):null;
  const review={status:'ready',scope:intent.scope,targets:ids.map(id=>({id,title:tasks[id].title,revision:tasks[id].revision})),startCount:references.startIds.length,scheduleCount:references.scheduleCount,otherReferenceCount:references.otherReferenceCount,continuationDate,continuationMode:topology.mode,survivorCount:topology.survivorIds.length,survivorProofReady,stopProofReady,tailProofReady,rootProofReady,canApply:Boolean(confirmation),...(confirmation?{confirmation}:{})};
  return {series,ids,candidate,confirmation,review,middle:survivorProofReady?middle:null,stopped:stopProofReady?stopped:null,tailSkip:tailProofReady?tailSkip:null,rootRemoval:rootProofReady?rootRemoval:null};
}
export function reviewRecurringDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-delete',false))return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    return prepareDeletion(room,intent,actor)?.review??unavailable();
  }catch{return unavailable();}
}
function validDeletedReceipt(room,receipt,intent,actor,command){
  if(!exact(receipt,[...receiptCore,'rootId','scope','deleted'])||receipt.kind!==intent.kind||receipt.taskKey!==intent.taskKey||receipt.revision!==intent.expectedRevision+1||receipt.scope!==intent.scope||receipt.digest!==command||receipt.authorUid!==actor.scope.uid||!stamp(receipt.committedAt)||!key(receipt.rootId)||!Array.isArray(receipt.deleted)||!receipt.deleted.length||receipt.deleted.length>500||Reflect.ownKeys(receipt.deleted).length!==receipt.deleted.length+1||receipt.deleted[0]?.id!==receipt.rootId)return false;
  if(intent.scope==='one'&&receipt.deleted.length!==1||intent.scope==='following'&&receipt.rootId!==intent.taskKey)return false;
  const tasks=room.shared?.tasks??{},starts=room.shared?.taskStarts??{},tombstones=room.operations?.taskLifecycleTombstones;
  if(!record(tasks)||!record(starts)||!record(tombstones))return false;
  const seen=new Set();
  for(const row of receipt.deleted){
    if(!exact(row,['id','revision'])||!key(row.id)||!revision(row.revision)||seen.has(row.id)||own(tasks,row.id)||own(starts,row.id)||!own(tombstones,row.id)||tombstones[row.id]!==row.revision)return false;
    seen.add(row.id);
  }
  return receipt.deleted.some(row=>row.id===intent.taskKey&&row.revision===receipt.revision);
}
export function planRoomRecurringDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-delete',true))return deny('invalid-intent');
    const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
    const {scope,now,allWrites,writes}=actor,{requestId,taskKey,expectedRevision}=intent;
    const command=commandDigest(scope,intent);
    if(own(writes,requestId)){
      if(!validDeletedReceipt(room,writes[requestId],intent,actor,command))return deny('request-id-reused');
      return {action:'replayed',taskKey,revision:expectedRevision+1};
    }
    const prepared=prepareDeletion(room,intent,actor);
    if(!prepared?.candidate||!prepared.confirmation||prepared.confirmation!==intent.confirmation)return deny('stale-or-unreviewed-deletion');
    const {candidate,series,ids}=prepared;
    const deleted=ids.map(id=>({id,revision:candidate.operations.taskLifecycleTombstones[id]}));
    const receipt={kind:intent.kind,taskKey,revision:expectedRevision+1,digest:command,authorUid:scope.uid,committedAt:now,rootId:series.root,scope:intent.scope,deleted};
    const next={...candidate,operations:{...candidate.operations,taskLifecycleWrites:{...allWrites,[scope.uid]:{...writes,[requestId]:receipt}}}};
    if(scanStagedRoom(next).status!=='ok'||!validDeletedReceipt(next,receipt,intent,actor,command))return deny('unreviewed-room');
    return {action:'commit',taskKey,revision:receipt.revision,room:next};
  }catch{return deny('invalid-room-or-intent');}
}

// Explicit internal-only first-interior removal. Never dispatch it through
// the existing recurring-delete contract or the public board transport.
function prepareMiddleDeletion(room,intent,actor,repeated=false){
  if(repeated){
    const tasks=room.shared?.tasks;
    if(tasks?.[intent.taskKey]?.revision!==intent.expectedRevision)return null;
    const built=buildRecurringMiddleHistoryRemovalV1(room,intent.taskKey,{...actor.scope,now:actor.now,requestId:intent.requestId});if(!built)return null;
    const {series,candidate,proof}=built;
    if(![proof.removed.parentId,proof.removed.nextId].every(id=>inspectTaskEditContractV577(tasks[id],candidate.shared.tasks[id],{taskKey:id,expectedRevision:tasks[id].revision}).candidateCompatible))return null;
    const effect={mode:'repeated-interior-removal',removed:proof.removed,edges:proof.edges,consumedCount:proof.consumedCount,survivorIds:proof.survivors.map(s=>s.id),previousProofDigest:proof.previousProofDigest,priorReceiptDigest:proof.priorReceiptDigest};
    const confirmation=recurringScopeConfirmationV1(series,tasks,plainIntent(intent),actor.scope,effect);if(!confirmation)return null;
    const receipt=prepareRecurringMiddleHistoryDeletionReceiptV1(candidate,{...plainIntent(intent),confirmation},actor.scope);
    return receipt?{candidate,confirmation,receipt,review:{status:'ready',canApply:true,continuationMode:'keep-existing',survivorCount:proof.survivors.length,confirmation}}:null;
  }
  const prepared=prepareDeletion(room,intent,actor);
  if(!prepared?.middle)return null;
  const {series,middle,review}=prepared,{proof,candidate}=middle;
  // Bind the reviewed original series and edge evidence, not the write-time
  // audit timestamp. A later trusted clock does not invalidate confirmation.
  const effect={mode:'first-interior-removal',removed:proof.removed,edges:proof.edges,consumedCount:proof.consumedCount,survivorIds:proof.survivors.map(s=>s.id)};
  const confirmation=recurringScopeConfirmationV1(series,room.shared.tasks,plainIntent(intent),actor.scope,effect);
  if(!confirmation)return null;
  const receipt=prepareRecurringMiddleDeletionReceiptV1(candidate,{...plainIntent(intent),confirmation},actor.scope);
  return receipt?{candidate,confirmation,receipt,review:{...review,canApply:true,confirmation}}:null;
}
function verifiedMiddleReceipt(room,intent,scope,repeated=false){
  if(repeated){
    const receipt=verifyRecurringMiddleHistoryDeletionReceiptV1(room,intent,scope);
    return receipt&&reviewRecurringMiddleHistoryStateV1(room,receipt.rootId,scope.roomId)?receipt:null;
  }
  const receipt=verifyRecurringMiddleDeletionReceiptV1(room,intent,scope);
  if(!receipt)return null;
  const series=reviewRecurringTaskSeriesAfterMiddleRemovalV1(room,receipt.rootId,scope.roomId,scope.uid,intent.requestId);
  return series&&series.removedId===intent.taskKey?receipt:null;
}
export function reviewRecurringMiddleDeletionV1(room,intent,trusted){return reviewMiddleDeletion(room,intent,trusted,false);}
export function reviewRecurringRepeatedMiddleDeletionV1(room,intent,trusted){return reviewMiddleDeletion(room,intent,trusted,true);}
function reviewMiddleDeletion(room,intent,trusted,repeated){
  try{
    if(!validIntent(intent,'recurring-middle-delete',false)||intent.scope!=='one')return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    return prepareMiddleDeletion(room,intent,actor,repeated)?.review??unavailable();
  }catch{return unavailable();}
}
export function planRoomRecurringMiddleDeletionV1(room,intent,trusted){return planMiddleDeletion(room,intent,trusted,false);}
export function planRoomRecurringRepeatedMiddleDeletionV1(room,intent,trusted){return planMiddleDeletion(room,intent,trusted,true);}
function planMiddleDeletion(room,intent,trusted,repeated){
  try{
    if(!validIntent(intent,'recurring-middle-delete',true)||intent.scope!=='one')return deny('invalid-intent');
    const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
    const {scope,allWrites,writes}=actor,{requestId,taskKey,expectedRevision}=intent;
    if(own(writes,requestId)){
      const receipt=verifiedMiddleReceipt(room,intent,scope,repeated);
      return receipt?{action:'replayed',taskKey,revision:receipt.revision}:deny('request-id-reused');
    }
    const prepared=prepareMiddleDeletion(room,intent,actor,repeated);
    if(!prepared||prepared.confirmation!==intent.confirmation)return deny('stale-or-unreviewed-deletion');
    const {candidate,receipt}=prepared;
    const next={...candidate,operations:{...candidate.operations,taskLifecycleWrites:{...allWrites,[scope.uid]:{...writes,[requestId]:receipt}}}};
    if(!verifiedMiddleReceipt(next,intent,scope,repeated)||receipt.revision!==expectedRevision+1)return deny('unreviewed-room');
    return {action:'commit',taskKey,revision:receipt.revision,room:next};
  }catch{return deny('invalid-room-or-intent');}
}

// Internal-only "following" deletion with a surviving root. The original
// recurring-delete entry point remains unchanged; no public dispatch here.
function prepareStoppedDeletion(room,intent,actor){
  const prepared=prepareDeletion(room,intent,actor);
  if(!prepared?.stopped)return null;
  const {series,stopped,review}=prepared,{proof,candidate}=stopped;
  const effect={mode:'stop-suffix',removed:proof.removed,edges:proof.edges,stopAfterId:proof.stopAfterId,consumedCount:proof.consumedCount,survivorIds:proof.survivors.map(s=>s.id)};
  const confirmation=recurringScopeConfirmationV1(series,room.shared.tasks,plainIntent(intent),actor.scope,effect);
  if(!confirmation)return null;
  const receipt=prepareRecurringStoppedReceiptV1(candidate,{...plainIntent(intent),confirmation},actor.scope);
  return receipt?{candidate,confirmation,receipt,review:{...review,canApply:true,confirmation}}:null;
}
function verifiedStoppedReceipt(room,intent,scope){
  const receipt=verifyRecurringStoppedReceiptV1(room,intent,scope);
  if(!receipt)return null;
  const series=reviewRecurringTaskSeriesAfterStopV1(room,receipt.rootId,scope.roomId,scope.uid,intent.requestId);
  return series&&series.stopAfterId===receipt.stopAfterId&&series.removedIds.length===receipt.deleted.length&&series.removedIds.every((id,i)=>id===receipt.deleted[i].id)?receipt:null;
}
export function reviewRecurringStoppedDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-stop-delete',false)||intent.scope!=='following')return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    return prepareStoppedDeletion(room,intent,actor)?.review??unavailable();
  }catch{return unavailable();}
}
export function planRoomRecurringStoppedDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-stop-delete',true)||intent.scope!=='following')return deny('invalid-intent');
    const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
    const {scope,allWrites,writes}=actor,{requestId,taskKey,expectedRevision}=intent;
    if(own(writes,requestId)){
      const receipt=verifiedStoppedReceipt(room,intent,scope);
      return receipt?{action:'replayed',taskKey,revision:receipt.revision}:deny('request-id-reused');
    }
    const prepared=prepareStoppedDeletion(room,intent,actor);
    if(!prepared||prepared.confirmation!==intent.confirmation)return deny('stale-or-unreviewed-deletion');
    const {candidate,receipt}=prepared;
    const next={...candidate,operations:{...candidate.operations,taskLifecycleWrites:{...allWrites,[scope.uid]:{...writes,[requestId]:receipt}}}};
    if(!verifiedStoppedReceipt(next,intent,scope)||receipt.revision!==expectedRevision+1)return deny('unreviewed-room');
    return {action:'commit',taskKey,revision:receipt.revision,room:next};
  }catch{return deny('invalid-room-or-intent');}
}

// Internal-only tail skip. Preview binds deterministic replacement values
// rather than the write-time audit timestamp.
function prepareTailDeletion(room,intent,actor){
  const prepared=prepareDeletion(room,intent,actor);if(!prepared?.tailSkip)return null;
  const {series,tailSkip,review}=prepared,{proof,candidate}=tailSkip;
  const replacement=proof.replacement?{id:proof.replacement.id,date:proof.replacement.date,dueDate:proof.replacement.dueDate,dueTime:proof.replacement.dueTime,generatedCount:proof.replacement.generatedCount}:null;
  const effect={mode:proof.mode,removed:proof.removed,edge:proof.edge,consumedCount:proof.consumedCount,replacement};
  const confirmation=recurringScopeConfirmationV1(series,room.shared.tasks,plainIntent(intent),actor.scope,effect);if(!confirmation)return null;
  const receipt=prepareRecurringTailReceiptV1(candidate,{...plainIntent(intent),confirmation},actor.scope);
  return receipt?{candidate,confirmation,receipt,review:{...review,canApply:true,confirmation}}:null;
}
function verifiedTailReceipt(room,intent,scope){
  const receipt=verifyRecurringTailReceiptV1(room,intent,scope);if(!receipt)return null;
  const series=reviewRecurringTaskSeriesAfterTailSkipV1(room,receipt.rootId,scope.roomId,scope.uid,intent.requestId);
  return series&&series.removedId===intent.taskKey?receipt:null;
}
export function reviewRecurringTailDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-tail-delete',false)||intent.scope!=='one')return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    return prepareTailDeletion(room,intent,actor)?.review??unavailable();
  }catch{return unavailable();}
}
export function planRoomRecurringTailDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-tail-delete',true)||intent.scope!=='one')return deny('invalid-intent');
    const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
    const {scope,allWrites,writes}=actor,{requestId,taskKey,expectedRevision}=intent;
    if(own(writes,requestId)){
      const receipt=verifiedTailReceipt(room,intent,scope);
      return receipt?{action:'replayed',taskKey,revision:receipt.revision,successorId:receipt.successorId,successorDate:receipt.successorDate}:deny('request-id-reused');
    }
    const prepared=prepareTailDeletion(room,intent,actor);
    if(!prepared||prepared.confirmation!==intent.confirmation)return deny('stale-or-unreviewed-deletion');
    const {candidate,receipt}=prepared;
    const next={...candidate,operations:{...candidate.operations,taskLifecycleWrites:{...allWrites,[scope.uid]:{...writes,[requestId]:receipt}}}};
    if(!verifiedTailReceipt(next,intent,scope)||receipt.revision!==expectedRevision+1)return deny('unreviewed-room');
    return {action:'commit',taskKey,revision:receipt.revision,successorId:receipt.successorId,successorDate:receipt.successorDate,room:next};
  }catch{return deny('invalid-room-or-intent');}
}

// Internal-only deletion of the original root. A generated replacement's
// date/deadline is confirmed, but write-time audit fields are not client input.
function prepareRootDeletion(room,intent,actor){
  const prepared=prepareDeletion(room,intent,actor);if(!prepared?.rootRemoval)return null;
  const {series,rootRemoval,review}=prepared,{proof,candidate}=rootRemoval;
  const replacement=proof.replacement?{id:proof.replacement.id,date:proof.replacement.date,dueDate:proof.replacement.dueDate,dueTime:proof.replacement.dueTime,generatedCount:proof.replacement.generatedCount}:null;
  const effect={mode:replacement?'replace-root':'keep-existing',removed:proof.removed,creation:proof.creation,edges:proof.edges,ruleUpdates:proof.ruleUpdates,ruleDigest:proof.ruleDigest,consumedCount:proof.consumedCount,replacement};
  const confirmation=recurringScopeConfirmationV1(series,room.shared.tasks,plainIntent(intent),actor.scope,effect);if(!confirmation)return null;
  const receipt=prepareRecurringRootRemovalReceiptV1(candidate,{...plainIntent(intent),confirmation},actor.scope);
  return receipt?{candidate,confirmation,receipt,review:{...review,canApply:true,confirmation}}:null;
}
function verifiedRootReceipt(room,intent,scope){
  const receipt=verifyRecurringRootRemovalReceiptV1(room,intent,scope);if(!receipt)return null;
  const proof=room.operations.recurringRootRemovalsV1[scope.uid][intent.requestId],head=proof.replacement?.id??proof.survivors[0]?.id;
  const series=reviewRecurringTaskSeriesAfterRootRemovalV1(room,head,scope.roomId,scope.uid,intent.requestId);
  return series&&series.removedId===intent.taskKey?receipt:null;
}
export function reviewRecurringRootDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-root-delete',false)||intent.scope!=='one')return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    return prepareRootDeletion(room,intent,actor)?.review??unavailable();
  }catch{return unavailable();}
}
export function planRoomRecurringRootDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-root-delete',true)||intent.scope!=='one')return deny('invalid-intent');
    const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
    const {scope,allWrites,writes}=actor,{requestId,taskKey,expectedRevision}=intent;
    if(own(writes,requestId)){
      const receipt=verifiedRootReceipt(room,intent,scope);
      return receipt?{action:'replayed',taskKey,revision:receipt.revision,successorId:receipt.successorId,successorDate:receipt.successorDate}:deny('request-id-reused');
    }
    const prepared=prepareRootDeletion(room,intent,actor);
    if(!prepared||prepared.confirmation!==intent.confirmation)return deny('stale-or-unreviewed-deletion');
    const {candidate,receipt}=prepared;
    const next={...candidate,operations:{...candidate.operations,taskLifecycleWrites:{...allWrites,[scope.uid]:{...writes,[requestId]:receipt}}}};
    if(!verifiedRootReceipt(next,intent,scope)||receipt.revision!==expectedRevision+1)return deny('unreviewed-room');
    return {action:'commit',taskKey,revision:receipt.revision,successorId:receipt.successorId,successorDate:receipt.successorDate,room:next};
  }catch{return deny('invalid-room-or-intent');}
}

// Common internal entry for the three user-facing scopes. Keep the exact
// historical operation kinds and confirmation/receipt formats underneath.
// A failed selected planner must never be retried as a different mutation.
export function reviewRecurringUnifiedDeletionV1(room,intent,trusted){
  try{
    if(!validIntent(intent,'recurring-delete',false))return unavailable();
    const actor=authorized(room,trusted);if(!actor)return {status:'forbidden'};
    if(own(actor.writes,intent.requestId))return {status:'conflict'};
    const base=prepareDeletion(room,intent,actor);
    if(base){
      const mode=selectRecurringDeleteModeV1(intent.scope,base.review);
      const {confirmation:ignored,...preview}=base.review;
      if(!mode)return {...preview,canApply:false};
      const command={...plainIntent(intent),kind:recurringDeleteKindV1(intent.scope,mode)};
      const prepared=mode==='whole'?base:mode==='middle'?prepareMiddleDeletion(room,command,actor):mode==='stop'?prepareStoppedDeletion(room,command,actor):mode==='tail'?prepareTailDeletion(room,command,actor):mode==='root'?prepareRootDeletion(room,command,actor):null;
      const review=prepared?.review;
      return review?.status==='ready'&&review.canApply===true&&digest(review.confirmation)?{...review,mode}:{...preview,canApply:false};
    }
    // The original series reviewer deliberately rejects a modified chain.
    // Only the explicit repeated-interior reviewer may reopen that scope.
    if(intent.scope!=='one')return unavailable();
    const prepared=prepareMiddleDeletion(room,{...plainIntent(intent),kind:'recurring-middle-delete'},actor,true);
    const review=prepared?.review,row=room.shared?.tasks?.[intent.taskKey];
    return review?.status==='ready'&&review.canApply===true&&digest(review.confirmation)&&record(row)?{...review,scope:'one',targets:[{id:intent.taskKey,title:row.title,revision:row.revision}],mode:'repeated-middle'}:unavailable();
  }catch{return unavailable();}
}
export function planRoomRecurringUnifiedDeletionV1(room,intent,trusted){
  try{
    if(!exact(intent,[...core,'scope','confirmation','mode'])||typeof intent.mode!=='string')return deny('invalid-intent');
    const {mode,...base}=intent;
    if(!validIntent(base,'recurring-delete',true))return deny('invalid-intent');
    const kind=recurringDeleteKindV1(base.scope,mode);if(!kind)return deny('invalid-intent');
    const command={...base,kind};
    if(mode==='whole')return planRoomRecurringDeletionV1(room,command,trusted);
    if(mode==='stop')return planRoomRecurringStoppedDeletionV1(room,command,trusted);
    if(mode==='tail')return planRoomRecurringTailDeletionV1(room,command,trusted);
    if(mode==='root')return planRoomRecurringRootDeletionV1(room,command,trusted);
    if(mode==='repeated-middle')return planRoomRecurringRepeatedMiddleDeletionV1(room,command,trusted);
    if(mode==='middle'){
      const actor=authorized(room,trusted);if(!actor)return deny('not-authorized');
      const receipt=own(actor.writes,base.requestId)?actor.writes[base.requestId]:null;
      // A confirmed first middle removal can be retried after later interior
      // removals, using the existing authoritative history replay only.
      if(receipt?.kind==='recurring-middle-delete'&&reviewRecurringMiddleHistoryStateV1(room,receipt.rootId,actor.scope.roomId)?.history.length>1)return planRoomRecurringRepeatedMiddleDeletionV1(room,command,trusted);
      return planRoomRecurringMiddleDeletionV1(room,command,trusted);
    }
    return deny('invalid-intent');
  }catch{return deny('invalid-room-or-intent');}
}
