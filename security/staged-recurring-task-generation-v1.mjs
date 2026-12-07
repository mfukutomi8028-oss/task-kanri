// Trusted series review and successor construction. No authorization or DB
// writes here: the lifecycle planner checks the actor and commits atomically.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {reviewedTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {canonicalTaskRecurrenceV1} from './task-recurrence-create-v1.mjs';
import {recurringRuleProofV1,reviewRecurringRuleProofChainV1} from './task-recurring-rule-evidence-v1.mjs';
export {recurringRuleProofV1};
import {buildRecurringTaskSuccessorV1} from './task-recurring-successor-v1.mjs';
import {reviewRecurringMiddleRemovalHistoryV1} from './task-recurring-middle-removal-v1.mjs';
import {reviewRecurringMiddleHistoryStateV1} from './task-recurring-middle-history-v1.mjs';
import {locateCommittedRecurringMiddleRemovalV1} from './task-recurring-middle-receipt-v1.mjs';
import {reviewRecurringStoppedSuffixHistoryV1} from './task-recurring-stopped-suffix-v1.mjs';
import {locateCommittedRecurringStopV1} from './task-recurring-stopped-receipt-v1.mjs';
import {reviewRecurringTailSkipHistoryV1} from './task-recurring-tail-skip-v1.mjs';
import {locateCommittedRecurringTailSkipV1} from './task-recurring-tail-receipt-v1.mjs';
import {reviewRecurringRootRemovalHistoryV1,locateCommittedRecurringRootRemovalV1} from './task-recurring-root-removal-v1.mjs';
import {validStagedTaskTransitionStatus} from './staged-status-settings-contract.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const childKey=(series,date)=>'rec-'+series+'-'+date;
const completed='完了';
const commonReceipt=['kind','taskKey','revision','digest','authorUid','committedAt'];
export function validRecurringTaskStatusIntentV1(v){
  return exact(v,['kind','requestId','taskKey','expectedRevision','status','completedMemo'])&&v.kind==='recurring-status'&&safeKey(v.requestId)&&key(v.taskKey)&&revision(v.expectedRevision)&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&validStagedTaskTransitionStatus(v.status)&&typeof v.completedMemo==='string'&&v.completedMemo.length<=2000&&!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v.completedMemo)&&(v.status===completed||v.completedMemo==='');
}
export const recurringStatusDigestV1=(roomId,uid,intent)=>hash(['task-recurring-status-v1',roomId,uid,intent.taskKey,intent.expectedRevision,intent.status,intent.completedMemo.trim()]);
function historyEvidence(row,uid,op,receipt){
  const events=Array.isArray(row.history)?row.history.filter(e=>e?.id===historyId(uid,op)):[];
  return events.length===1&&events[0].createdAt===receipt.committedAt&&typeof events[0].author==='string'&&events[0].author.length>0&&typeof events[0].text==='string'?events[0]:null;
}
const validReceipt=(r,uid,keys)=>exact(r,keys)&&r.authorUid===uid&&key(r.taskKey)&&revision(r.revision)&&digest(r.digest)&&stamp(r.committedAt);
export function reviewRecurringTaskSeriesV1(room,selected,roomId){return reviewSeries(room,selected,roomId,null);}
// Explicit read-only candidate review. Existing mutation planners deliberately
// use the original entry point until removal persistence and replay are ready.
export function reviewRecurringTaskSeriesAfterMiddleRemovalV1(room,selected,roomId,uid,requestId){
  return safeKey(uid)&&safeKey(requestId)?reviewSeries(room,selected,roomId,{uid,requestId}):null;
}
// Internal committed-proof review. Never treat an uncommitted preview as a
// writable series, and do not use the historical actor as current authority.
export function reviewCommittedRecurringTaskSeriesV1(room,selected,roomId){
  try{
    if(!key(selected)||scanStagedRoom(room).status!=='ok')return null;
    const tasks=room.shared?.tasks;
    if(!record(tasks)||!own(tasks,selected))return null;
    const root=reviewedTaskRecurrenceV1(tasks[selected])?.seriesId;
    const locator=locateCommittedRecurringMiddleRemovalV1(room,roomId,root);
    if(!locator)return null;
    const series=reviewRecurringTaskSeriesAfterMiddleRemovalV1(room,selected,roomId,locator.uid,locator.requestId);
    if(!series||series.removedId!==locator.removedId)return null;
    const removed=room.operations.recurringMiddleRemovalsV1[locator.uid][locator.requestId].removed;
    return {...series,removal:{id:removed.id,parentId:removed.parentId,occurrenceDate:removed.occurrenceDate,committedAt:locator.committedAt}};
  }catch{return null;}
}
// Candidate-only and committed review entry points are intentionally separate.
export function reviewRecurringTaskSeriesAfterStopV1(room,selected,roomId,uid,requestId){
  return safeKey(uid)&&safeKey(requestId)?reviewSeries(room,selected,roomId,{uid,requestId,stopped:true}):null;
}
export function reviewCommittedRecurringStoppedSeriesV1(room,selected,roomId){
  try{
    if(!key(selected)||scanStagedRoom(room).status!=='ok')return null;
    const tasks=room.shared?.tasks;
    if(!record(tasks)||!own(tasks,selected))return null;
    const root=reviewedTaskRecurrenceV1(tasks[selected])?.seriesId;
    const locator=locateCommittedRecurringStopV1(room,roomId,root);
    if(!locator)return null;
    const series=reviewRecurringTaskSeriesAfterStopV1(room,selected,roomId,locator.uid,locator.requestId);
    return series&&series.stopAfterId===locator.stopAfterId?series:null;
  }catch{return null;}
}
export function reviewRecurringTaskSeriesAfterTailSkipV1(room,selected,roomId,uid,requestId){
  return safeKey(uid)&&safeKey(requestId)?reviewSeries(room,selected,roomId,{uid,requestId,tailSkip:true}):null;
}
export function reviewCommittedRecurringTailSkipSeriesV1(room,selected,roomId){
  try{
    if(!key(selected)||scanStagedRoom(room).status!=='ok')return null;
    const tasks=room.shared?.tasks;if(!record(tasks)||!own(tasks,selected))return null;
    const root=reviewedTaskRecurrenceV1(tasks[selected])?.seriesId;
    const locator=locateCommittedRecurringTailSkipV1(room,roomId,root);if(!locator)return null;
    const series=reviewRecurringTaskSeriesAfterTailSkipV1(room,selected,roomId,locator.uid,locator.requestId);
    return series&&series.removedId===locator.removedId?series:null;
  }catch{return null;}
}
// A rootless series retains the original creation and rule-change digests. Only reviewed
// surviving tasks may be selected; the deleted root can never be a write target.
function authoritativeRootlessSeries(room,selected,roomId,uid,requestId,series){
  if(!series||!series.ids.includes(selected)||Object.keys(room.shared.tasks).length>500)return null;
  const proof=room.operations.recurringRootRemovalsV1[uid][requestId],creation=room.operations.taskLifecycleWrites[proof.creation.uid][proof.creation.op];
  const tasks=room.shared.tasks,head=reviewedTaskRecurrenceV1(tasks[series.headId]);
  if(!head||head.seriesId!==series.root)return null;
  const repeat=canonicalTaskRecurrenceV1({method:head.method,rule:head.rule});
  const ruleUpdates=proof.ruleUpdates.map(({uid,op})=>room.operations.taskLifecycleWrites[uid][op]);
  if(!repeat||!reviewRecurringRuleProofChainV1(creation.recurrenceDigest,recurringRuleProofV1(roomId,series.root,repeat),ruleUpdates))return null;
  if(series.ids.some(id=>{const row=tasks[id],r=reviewedTaskRecurrenceV1(row);return !r||r.seriesId!==series.root||!validStagedTaskTransitionStatus(row.status)||!isDeepStrictEqual(canonicalTaskRecurrenceV1({method:r.method,rule:r.rule}),repeat);}))return null;
  return {...series,repeat};
}
export function reviewRecurringTaskSeriesAfterRootRemovalV1(room,selected,roomId,uid,requestId){
  try{return authoritativeRootlessSeries(room,selected,roomId,uid,requestId,reviewRecurringRootRemovalHistoryV1(room,roomId,uid,requestId));}catch{return null;}
}
export function reviewCommittedRecurringRootRemovedSeriesV1(room,selected,roomId){
  try{
    if(!key(selected)||scanStagedRoom(room).status!=='ok'||!record(room.shared?.tasks)||!own(room.shared.tasks,selected))return null;
    const root=reviewedTaskRecurrenceV1(room.shared.tasks[selected])?.seriesId;
    const located=locateCommittedRecurringRootRemovalV1(room,roomId,root);
    return located?authoritativeRootlessSeries(room,selected,roomId,located.uid,located.requestId,located.series):null;
  }catch{return null;}
}
// The explicit repeated-removal route has its own committed history proof.
export function reviewCommittedRecurringRepeatedMiddleSeriesV1(room,selected,roomId){
  try{
    if(!key(selected)||scanStagedRoom(room).status!=='ok'||!record(room.shared?.tasks)||!own(room.shared.tasks,selected))return null;
    const root=reviewedTaskRecurrenceV1(room.shared.tasks[selected])?.seriesId,state=reviewRecurringMiddleHistoryStateV1(room,root,roomId);
    if(!state||!state.ids.includes(selected))return null;
    const removals=state.history.map(({proof:p})=>({id:p.removed.id,parentId:state.historicalIds[state.historicalIds.indexOf(p.removed.id)-1],occurrenceDate:p.removed.occurrenceDate,committedAt:p.committedAt}));
    return {root,ids:state.ids,repeat:state.repeat,consumedCount:state.consumedCount,removals};
  }catch{return null;}
}
function reviewSeries(room,selected,roomId,locator){
  try{
    if(!record(room)||!safeKey(roomId)||!key(selected)||scanStagedRoom(room).status!=='ok')return null;
    const tasks=room.shared?.tasks,ops=room.operations;
    if(!record(tasks)||!own(tasks,selected)||Object.keys(tasks).length>500||!record(ops))return null;
    const writes=ops.taskLifecycleWrites,tombstones=map(ops,'taskLifecycleTombstones');
    if(!record(writes)||!tombstones)return null;
    const selectedRule=reviewedTaskRecurrenceV1(tasks[selected]);if(!selectedRule)return null;
    const root=selectedRule.seriesId,source=own(tasks,root)?tasks[root]:null,rootRule=reviewedTaskRecurrenceV1(source);
    if(!rootRule||rootRule.seriesId!==root||rootRule.occurrenceDate!==''||source.recurringParentId!=='')return null;
    let removal=null,removed=null,stopped=null,tailSkip=null;
    if(locator?.tailSkip){
      const {uid,requestId}=locator;
      if(!reviewRecurringTailSkipHistoryV1(room,roomId,uid,requestId))return null;
      tailSkip=ops.recurringTailSkipsV1[uid][requestId];const slot=tailSkip.removed;
      if(tailSkip.root!==root||!reviewedTaskRecurrenceV1({...source,id:slot.id,recurrenceRule:{...source.recurrenceRule,occurrenceDate:slot.occurrenceDate,generatedCount:slot.generatedCount}}))return null;
    }else if(locator?.stopped){
      const {uid,requestId}=locator;
      if(!reviewRecurringStoppedSuffixHistoryV1(room,roomId,uid,requestId))return null;
      stopped=ops.recurringStoppedSuffixV1[uid][requestId];
      if(stopped.root!==root||!stopped.removed.every(slot=>reviewedTaskRecurrenceV1({...source,id:slot.id,recurrenceRule:{...source.recurrenceRule,occurrenceDate:slot.occurrenceDate,generatedCount:slot.generatedCount}})))return null;
    }else if(locator){
      const {uid,requestId}=locator,ledger=ops.recurringMiddleRemovalsV1;
      // The history reviewer permits one removal per series, not per room.
      if(!reviewRecurringMiddleRemovalHistoryV1(room,roomId,uid,requestId))return null;
      removal=ledger[uid][requestId];removed=removal.removed;
      if(removal.root!==root||!removed.occurrenceDate||removed.id!==childKey(root,removed.occurrenceDate)||!reviewedTaskRecurrenceV1({...source,id:removed.id,recurrenceRule:{...source.recurrenceRule,occurrenceDate:removed.occurrenceDate,generatedCount:removed.generatedCount}}))return null;
    }
    const repeat=canonicalTaskRecurrenceV1({method:rootRule.method,rule:rootRule.rule});
    const proof=recurringRuleProofV1(roomId,root,repeat);
    const roots=[],ruleUpdates=[],edges=new Map();
    for(const [uid,entries] of Object.entries(writes)){
      if(!safeKey(uid)||!record(entries))return null;
      for(const [op,r] of Object.entries(entries)){
        if(!record(r))return null;
        if(r.kind==='create-recurring'&&r.taskKey===root){
          if(!safeKey(op)||!validReceipt(r,uid,[...commonReceipt,'recurrenceDigest'])||r.revision!==1||!digest(r.recurrenceDigest)||root!=='formalTask_'+hash([uid,op])||source.createdAt!==r.committedAt||historyEvidence(source,uid,op,r)?.text!=='タスクを作成しました。')return null;
          roots.push(r);
        }
        if(r.kind==='recurring-rule-update'&&r.taskKey===root){
          if(!safeKey(op)||!validReceipt(r,uid,[...commonReceipt,'selectedId','selectedRevision','previousRuleDigest','recurrenceDigest','previousRuleJson'])||r.revision>source.revision||!key(r.selectedId)||!revision(r.selectedRevision)||!digest(r.previousRuleDigest)||!digest(r.recurrenceDigest)||typeof r.previousRuleJson!=='string'||r.previousRuleJson.length>8192||historyEvidence(source,uid,op,r)?.text!=='繰り返し条件を変更しました。')return null;
          const previous=canonicalTaskRecurrenceV1(JSON.parse(r.previousRuleJson));
          if(!previous||JSON.stringify(previous)!==r.previousRuleJson||recurringRuleProofV1(roomId,root,previous)!==r.previousRuleDigest)return null;
          ruleUpdates.push({uid,op,r});
        }
        if(r.kind==='recurring-status'&&r.successorId){
          const list=edges.get(r.taskKey)??[];list.push({uid,op,r});edges.set(r.taskKey,list);
        }
      }
    }
    if(roots.length!==1||!reviewRecurringRuleProofChainV1(roots[0].recurrenceDigest,proof,ruleUpdates.map(({r})=>r)))return null;
    const ids=[],seen=new Set();let id=root,parent='',priorDate='',removedSeen=false;
    while(id){
      if(!key(id)||seen.has(id)||!own(tasks,id)||own(tombstones,id))return null;
      const row=tasks[id],r=reviewedTaskRecurrenceV1(row);
      if(!r||row.id!==id||r.seriesId!==root||!revision(row.revision)||!validStagedTaskTransitionStatus(row.status)||row.recurringParentId!==parent||typeof row.nextRecurringTaskId!=='string'||!Array.isArray(row.history)||!isDeepStrictEqual(canonicalTaskRecurrenceV1({method:r.method,rule:r.rule}),repeat))return null;
      const index=ids.length+Number(removedSeen),next=row.nextRecurringTaskId;
      if(index===0?r.occurrenceDate!=='':!r.occurrenceDate||r.occurrenceDate<=priorDate||id!==childKey(root,r.occurrenceDate))return null;
      const stoppedTail=stopped?.stopAfterId===id,tailBridge=tailSkip?.removed.parentId===id;
      if(r.generatedCount!==index+(next||stoppedTail||tailBridge?1:0))return null;
      const evidence=edges.get(id)??[];
      const bridge=removed?.parentId===id;
      if(tailBridge){
        const slot=tailSkip.removed;
        if(removedSeen||seen.has(slot.id)||slot.generatedCount!==index+1||slot.occurrenceDate<=r.occurrenceDate||next!==(tailSkip.replacement?.id??'')||evidence.length!==1||evidence[0].r.successorId!==slot.id)return null;
        removedSeen=true;seen.add(slot.id);
      }else if(stoppedTail){
        // The suffix reviewer proves the historical edge, tombstones and stop audit.
        if(next||evidence.length!==1||evidence[0].r.successorId!==stopped.removed[0].id)return null;
        for(const slot of stopped.removed){if(seen.has(slot.id))return null;seen.add(slot.id);}
      }else if(bridge){
        if(removedSeen||!next||next!==removed.nextId||!own(tasks,next)||removed.generatedCount!==index+2||removed.occurrenceDate<=r.occurrenceDate||evidence.length!==1)return null;
        const {uid,op,r:incoming}=evidence[0],outgoingEdges=edges.get(removed.id)??[];
        if(!safeKey(op)||!validReceipt(incoming,uid,[...commonReceipt,'successorId','successorDate'])||incoming.revision>=removal.survivors.find(s=>s.id===id).revision||incoming.successorId!==removed.id||incoming.successorDate!==removed.occurrenceDate||incoming.committedAt>removal.committedAt||!historyEvidence(row,uid,op,incoming)||outgoingEdges.length!==1)return null;
        const {uid:outUid,op:outOp,r:outgoing}=outgoingEdges[0],child=tasks[next];
        if(!safeKey(outOp)||!validReceipt(outgoing,outUid,[...commonReceipt,'successorId','successorDate'])||outgoing.revision>=removed.revision||outgoing.successorId!==next||outgoing.successorDate!==child?.recurrenceRule?.occurrenceDate||outgoing.committedAt!==child?.createdAt||outgoing.committedAt<incoming.committedAt||outgoing.committedAt>removal.committedAt||child?.operationId!==next||historyEvidence(child,outUid,outOp,outgoing)?.author!==child.createdBy)return null;
        removedSeen=true;seen.add(removed.id);
      }else if(next){
        if(evidence.length!==1||!own(tasks,next)||!key(next))return null;
        const {uid,op,r:receipt}=evidence[0],child=tasks[next];
        if(!safeKey(op)||!validReceipt(receipt,uid,[...commonReceipt,'successorId','successorDate'])||receipt.revision>row.revision||receipt.successorId!==next||receipt.successorDate!==child?.recurrenceRule?.occurrenceDate||receipt.committedAt!==child?.createdAt||!historyEvidence(row,uid,op,receipt)||child?.operationId!==next)return null;
        const created=Array.isArray(child.history)?child.history.filter(e=>e?.id===historyId(uid,op)):[];
        if(created.length!==1||created[0].createdAt!==receipt.committedAt||created[0].author!==child.createdBy)return null;
      }else if(evidence.length)return null;
      ids.push(id);seen.add(id);parent=id;priorDate=bridge?removed.occurrenceDate:tailBridge?tailSkip.removed.occurrenceDate:r.occurrenceDate;id=next;
    }
    if(!ids.includes(selected)||(removed||tailSkip)&&!removedSeen||stopped&&(!isDeepStrictEqual(ids,stopped.survivors.map(s=>s.id))||ids.at(-1)!==stopped.stopAfterId))return null;
    for(const {uid,op,r} of ruleUpdates){
      if(!seen.has(r.selectedId)||!own(tasks,r.selectedId)||tasks[r.selectedId].revision<r.selectedRevision||historyEvidence(tasks[r.selectedId],uid,op,r)?.text!=='繰り返し条件を変更しました。')return null;
    }
    // Reject external incoming/outgoing edges and disconnected same-series rows.
    for(const [other,row] of Object.entries(tasks))if(!seen.has(other)&&record(row)&&(seen.has(row.recurringParentId)||seen.has(row.nextRecurringTaskId)||seen.has(row.recurrenceRule?.seriesId)))return null;
    for(const [parent,evidence] of edges)if(!seen.has(parent)&&evidence.some(({r})=>seen.has(r.successorId)))return null;
    return {root,ids,repeat,...(removed?{removedId:removed.id,consumedCount:tasks[ids.at(-1)].recurrenceRule.generatedCount}:{}),...(stopped?{stopped:true,stopAfterId:stopped.stopAfterId,consumedCount:stopped.consumedCount,removedIds:stopped.removed.map(s=>s.id),removal:{id:stopped.removed[0].id,parentId:stopped.stopAfterId,occurrenceDate:stopped.removed[0].occurrenceDate,committedAt:stopped.committedAt}}:{}),...(tailSkip?{stopped:tailSkip.mode==='exhausted',removedId:tailSkip.removed.id,consumedCount:tasks[ids.at(-1)].recurrenceRule.generatedCount,removal:{id:tailSkip.removed.id,parentId:tailSkip.removed.parentId,occurrenceDate:tailSkip.removed.occurrenceDate,committedAt:tailSkip.committedAt}}:{})};
  }catch{return null;}
}
export function prepareRecurringTaskGenerationV1(room,taskKey,after,actor){return prepareGeneration(room,taskKey,after,actor,reviewRecurringTaskSeriesV1);}
export function prepareRecurringTaskGenerationAfterMiddleRemovalV1(room,taskKey,after,actor){return prepareGeneration(room,taskKey,after,actor,reviewCommittedRecurringTaskSeriesV1);}
export function prepareRecurringTaskGenerationAfterStopV1(room,taskKey,after,actor){return prepareGeneration(room,taskKey,after,actor,reviewCommittedRecurringStoppedSeriesV1);}
export function prepareRecurringTaskGenerationAfterTailSkipV1(room,taskKey,after,actor){return prepareGeneration(room,taskKey,after,actor,reviewCommittedRecurringTailSkipSeriesV1);}
export function prepareRecurringTaskGenerationAfterRootRemovalV1(room,taskKey,after,actor){return prepareGeneration(room,taskKey,after,actor,reviewCommittedRecurringRootRemovedSeriesV1);}
export function prepareRecurringTaskGenerationAfterRepeatedMiddleRemovalV1(room,taskKey,after,actor){return prepareGeneration(room,taskKey,after,actor,reviewCommittedRecurringRepeatedMiddleSeriesV1);}
function prepareGeneration(room,taskKey,after,actor,review){
  try{
    const {uid,roomId,requestId,author,now}=actor;
    if(!safeKey(uid)||!safeKey(requestId)||!stamp(now)||typeof author!=='string'||!author||!record(after))return null;
    const series=review(room,taskKey,roomId);if(!series)return null;
    const tasks=room.shared.tasks,before=tasks[taskKey];
    if(after.id!==taskKey||after.revision!==before.revision+1||!validStagedTaskTransitionStatus(after.status)||after.status===before.status||after.nextRecurringTaskId!==before.nextRecurringTaskId||after.recurringParentId!==before.recurringParentId||!isDeepStrictEqual(after.recurrenceRule,before.recurrenceRule)||after.recurrence!==before.recurrence)return null;
    if(series.stopped||after.status!==completed||before.nextRecurringTaskId)return {parent:after,child:null};
    const result=buildRecurringTaskSuccessorV1(before,{uid,requestId,author,now});if(!result)return null;
    const {child}=result;if(!child)return {parent:after,child:null};
    const id=child.id,tombstones=map(room.operations,'taskLifecycleTombstones');
    if(own(tasks,id)||!tombstones||own(tombstones,id)||Object.keys(tasks).length>=500)return null;
    if(Object.values(tasks).some(row=>row?.recurringParentId===id||row?.nextRecurringTaskId===id||row?.recurrenceRule?.seriesId===id))return null;
    const parent={...after,recurrenceRule:{...before.recurrenceRule,generatedCount:child.recurrenceRule.generatedCount},nextRecurringTaskId:id};
    return {parent,child};
  }catch{return null;}
}
// Preserve the existing internal import contract without duplicating projection logic.
export {inferRecurringTaskStartV1,appendRecurringTaskStartsV1} from './task-recurring-start-projection-v1.mjs';
