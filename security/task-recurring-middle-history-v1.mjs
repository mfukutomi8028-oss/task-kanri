// Internal repeated interior-removal candidate and historical review.
// Existing immutable server-owned receipts are required. This module neither
// authenticates the caller nor writes to storage; mixed removal types and
// rule changes remain excluded until their archival contracts are composed.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {appendRecurringMiddleHistoryProofV1,isRecurringRemovalProofPathV1} from './task-recurring-removal-ledgers-v1.mjs';
import {reviewRecurringMiddleHistoryTopologyV1,planRecurringMiddleHistoryRemovalV1} from './task-recurring-removal-proof-v1.mjs';
import {survivorProof,reviewStatusHistory} from './task-recurring-survivor-history-v1.mjs';
import {buildRecurringTaskSuccessorV1} from './task-recurring-successor-v1.mjs';
import {reviewedTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {recurringRuleProofV1} from './task-recurring-rule-evidence-v1.mjs';
import {validStagedTaskTransitionStatus} from './staged-status-settings-contract.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-1;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const audit='Recurring occurrence removed; existing successor retained.';
const snapshotKeys=['id','rowDigest','revision','historyLength','historyDigest','staticDigest','status','updatedAt'];
const proofKeys=['version','roomId','uid','requestId','committedAt','root','removed','consumedCount','edges','survivors','proofDigest'];
const receiptKeys=['kind','taskKey','revision','digest','authorUid','committedAt'];
const historic=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits']);
const snapshotValid=(s,extra=[])=>exact(s,[...snapshotKeys,...extra])&&key(s.id)&&revision(s.revision)&&Number.isSafeInteger(s.historyLength)&&s.historyLength>=1&&s.historyLength<=2000&&[s.rowDigest,s.historyDigest,s.staticDigest].every(digest)&&stamp(s.updatedAt)&&validStagedTaskTransitionStatus(s.status);
const validReceipt=(r,uid,extra)=>exact(r,[...receiptKeys,...extra])&&r.authorUid===uid&&revision(r.revision)&&digest(r.digest)&&stamp(r.committedAt);
function event(row,uid,op,at){
  const matches=Array.isArray(row?.history)?row.history.filter(e=>e?.id===historyId(uid,op)):[];
  const e=matches[0];return matches.length===1&&exact(e,['id','author','text','createdAt'])&&e.createdAt===at&&typeof e.author==='string'&&e.author.length>0&&e.author.length<=64&&typeof e.text==='string'?e:null;
}
function liveSeries(tasks,root){
  if(!record(tasks)||!key(root))return null;
  const ids=[],seen=new Set();let id=root;
  while(id){if(!key(id)||seen.has(id)||ids.length>=500||!own(tasks,id)||!record(tasks[id]))return null;ids.push(id);seen.add(id);id=tasks[id].nextRecurringTaskId;if(typeof id!=='string')return null;}
  return {root,ids};
}
function receiptCutoff(history,at,receipts){
  const bounds=new Map();
  for(let i=0;i<=at;i++){const p=history[i].proof;bounds.set(p.removed.id,p.removed.revision-1);}
  const p=history[at].proof;
  for(const s of p.survivors)bounds.set(s.id,s.revision-Number(s.id===p.removed.parentId||s.id===p.removed.nextId));
  const entries=receipts.filter(({r})=>bounds.has(r.taskKey)&&r.revision<=bounds.get(r.taskKey));
  if(entries.some(({r})=>r.committedAt>p.committedAt))return null;
  return hash(entries.map(({uid,op,r})=>[uid,op,hash(r)]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0));
}
function generationEvidence(room,state,roomId){
  const {root,ids,historicalIds,history}=state,tasks=room.shared.tasks,writes=room.operations.taskLifecycleWrites;
  if(!record(writes))return null;
  const positions=new Map(historicalIds.map((id,i)=>[id,i])),removed=new Map(history.map(({proof:p})=>[p.removed.id,p])),edges=new Map(),receipts=[],revisions=new Set();
  const rule=reviewedTaskRecurrenceV1(tasks[root]);if(!rule)return null;
  const repeat={method:rule.method,rule:rule.rule},ruleProof=recurringRuleProofV1(roomId,root,repeat);if(!ruleProof)return null;
  for(const id of ids){const row=tasks[id],r=reviewedTaskRecurrenceV1(row);if(!r||!validStagedTaskTransitionStatus(row.status)||row.operationId!==id||!stamp(row.createdAt)||!Array.isArray(row.history)||recurringRuleProofV1(roomId,root,{method:r.method,rule:r.rule})!==ruleProof)return null;}
  let creation=null;
  for(const [uid,entries] of Object.entries(writes)){
    if(!safeKey(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!safeKey(op)||!record(r))return null;
      if(r.kind==='recurring-rule-update'&&(positions.has(r.taskKey)||positions.has(r.selectedId)))return null;
      if(r.kind==='create-recurring'&&positions.has(r.taskKey)){
        if(creation||r.taskKey!==root||!validReceipt(r,uid,['recurrenceDigest'])||r.revision!==1||r.recurrenceDigest!==ruleProof||root!=='formalTask_'+hash([uid,op])||tasks[root].createdAt!==r.committedAt||event(tasks[root],uid,op,r.committedAt)?.text!=='\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002')return null;
        creation=r;receipts.push({uid,op,r});continue;
      }
      if(r.kind!=='recurring-status'||!positions.has(r.taskKey)&&!positions.has(r.successorId))continue;
      const i=positions.get(r.taskKey),from=tasks[r.taskKey],to=tasks[r.successorId],gone=removed.get(r.taskKey),limit=gone?gone.removed.revision-1:from?.revision;
      if(i===undefined||!validReceipt(r,uid,['successorId','successorDate'])||r.revision<=1||r.revision>limit||typeof r.successorId!=='string'||typeof r.successorDate!=='string'||Boolean(r.successorId)!==Boolean(r.successorDate)||revisions.has(r.taskKey+'\n'+r.revision)||gone&&r.committedAt>gone.committedAt||from&&!event(from,uid,op,r.committedAt))return null;
      revisions.add(r.taskKey+'\n'+r.revision);receipts.push({uid,op,r});
      if(!r.successorId)continue;
      if(edges.has(r.taskKey)||historicalIds[i+1]!==r.successorId||r.successorDate!==r.successorId.slice(-10)||to&&(to.createdAt!==r.committedAt||event(to,uid,op,r.committedAt)?.author!==to.createdBy))return null;
      const deletedChild=removed.get(r.successorId);if(deletedChild&&(r.committedAt>deletedChild.committedAt||deletedChild.removedBefore&&r.committedAt!==deletedChild.removedBefore.createdAt))return null;
      edges.set(r.taskKey,{from:r.taskKey,to:r.successorId,uid,op,receiptDigest:hash(r),committedAt:r.committedAt});
    }
  }
  if(!creation||edges.size!==historicalIds.length-1)return null;
  let previousAt=creation.committedAt;
  for(const id of historicalIds.slice(0,-1)){const edge=edges.get(id);if(!edge||edge.committedAt<previousAt)return null;previousAt=edge.committedAt;}
  const ref=id=>{const {committedAt,...edge}=edges.get(id);return edge;};
  for(const {proof:p} of history){
    const i=positions.get(p.removed.id),a=edges.get(historicalIds[i-1]),b=edges.get(p.removed.id);
    if(!a||!b||a.committedAt>p.committedAt||b.committedAt>p.committedAt||!isDeepStrictEqual(p.edges,[ref(historicalIds[i-1]),ref(p.removed.id)]))return null;
  }
  return {repeat,receipts,edges,ref};
}
// Check every surviving prefix against its immutable snapshot. Earlier rows
// removed by a later operation retain only the verified pre-removal snapshot.
function auditHistory(tasks,state,evidence){
  const {history,historicalIds}=state,positions=new Map(historicalIds.map((id,i)=>[id,i])),removed=new Map(history.map(({proof:p})=>[p.removed.id,p]));
  for(const [i,{proof:p}] of history.entries()){
    const chained=i>0;
    if(!exact(p,[...proofKeys,...(chained?['previousProofDigest','removedBefore','priorReceiptDigest']:[])])||chained&&(!snapshotValid(p.removedBefore,['createdAt'])||p.removedBefore.id!==p.removed.id||p.removedBefore.revision!==p.removed.revision-1||!stamp(p.removedBefore.createdAt)||p.removedBefore.createdAt>p.committedAt||p.removedBefore.updatedAt>p.committedAt||!digest(p.priorReceiptDigest)||receiptCutoff(history,i,evidence.receipts)!==p.priorReceiptDigest))return false;
    for(const [j,s] of p.survivors.entries()){
      if(!snapshotValid(s))return false;
      const row=tasks[s.id],gone=removed.get(s.id),changed=s.id===p.removed.parentId||s.id===p.removed.nextId;
      if(row){
        if(row.revision<s.revision||row.history.length!==s.historyLength+row.revision-s.revision||hash(row.history.slice(0,s.historyLength))!==s.historyDigest)return false;
        const historicalRow={...row,recurringParentId:p.survivors[j-1]?.id??'',nextRecurringTaskId:p.survivors[j+1]?.id??'',recurrenceRule:{...row.recurrenceRule,generatedCount:positions.get(s.id)+Number(j<p.survivors.length-1)}};
        if(survivorProof(historicalRow).staticDigest!==s.staticDigest)return false;
        if(changed){const e=event(row,p.uid,p.requestId,p.committedAt);if(!e||e.text!==audit||row.history[s.historyLength-1]?.id!==e.id)return false;}
      }else{
        const before=gone?.removedBefore;if(!before||before.revision<s.revision||before.historyLength!==s.historyLength+before.revision-s.revision)return false;
        if(before.revision===s.revision){const {createdAt,...snapshot}=before;if(!isDeepStrictEqual(s,snapshot))return false;}
      }
    }
  }
  return true;
}
function noExternalReferences(room,history){
  const ids=new Set(history.map(({proof:p})=>p.removed.id)),long=[...ids].filter(id=>id.length>=32);
  const scan=scanStagedRoom(room,(v,path)=>typeof v==='string'&&(ids.has(v)||long.some(id=>v.includes(id)))&&!(path[0]==='operations'&&historic.has(path[1]))&&!history.some(e=>isRecurringRemovalProofPathV1(path,e.ledger,e.uid,e.requestId)));
  return scan.status==='ok'&&!scan.found;
}
export function reviewRecurringMiddleHistoryStateV1(room,root,roomId,pending=null){
  try{
    if(scanStagedRoom(room).status!=='ok')return null;
    const tasks=room.shared?.tasks,series=liveSeries(tasks,root);if(!series)return null;
    const state=reviewRecurringMiddleHistoryTopologyV1(room,series,roomId,pending);if(!state)return null;
    const evidence=generationEvidence(room,state,roomId);if(!evidence||!auditHistory(tasks,state,evidence)||!noExternalReferences(room,state.history))return null;
    const latest=state.history.at(-1).proof,writes=room.operations.taskLifecycleWrites,reviewedIds=[];let child=null;
    for(const [i,s] of latest.survivors.entries()){
      const row=tasks[s.id],tail=i===latest.survivors.length-1;
      const reviewed=reviewStatusHistory(row,s,writes,roomId,latest.committedAt,tail?latest.consumedCount:null,buildRecurringTaskSuccessorV1);if(!reviewed)return null;
      reviewedIds.push(s.id);if(tail)child=reviewed.child;
    }
    while(child){
      if(reviewedIds.length>=500||reviewedIds.includes(child.id)||!own(tasks,child.id))return null;
      const row=tasks[child.id],reviewed=reviewStatusHistory(row,survivorProof(child),writes,roomId,child.createdAt,child.recurrenceRule.generatedCount,buildRecurringTaskSuccessorV1);if(!reviewed)return null;
      reviewedIds.push(child.id);child=reviewed.child;
    }
    if(!isDeepStrictEqual(reviewedIds,state.ids))return null;
    return {...state,repeat:evidence.repeat};
  }catch{return null;}
}
export function buildRecurringMiddleHistoryRemovalV1(room,selected,actor){
  try{
    if(!record(actor)||!safeKey(actor.uid)||!safeKey(actor.roomId)||!safeKey(actor.requestId)||!['editor','admin'].includes(actor.role)||!stamp(actor.now)||typeof actor.displayName!=='string'||!actor.displayName||actor.displayName.length>64||scanStagedRoom(room).status!=='ok'||!key(selected))return null;
    const tasks=room.shared?.tasks,ops=room.operations,old=tasks?.[selected],root=old?.recurrenceRule?.seriesId;
    if(!record(old)||old.knowledgeId||own(room.shared.taskStarts??{},selected)||actor.now<old.updatedAt)return null;
    const state=reviewRecurringMiddleHistoryStateV1(room,root,actor.roomId);if(!state||actor.now<state.history.at(-1).proof.committedAt||state.ids.some(id=>tasks[id].updatedAt>actor.now))return null;
    const topology=planRecurringMiddleHistoryRemovalV1(room,state,selected,actor.roomId);if(!topology)return null;
    const evidence=generationEvidence(room,state,actor.roomId);if(!evidence)return null;
    const {removed:[removed],survivorIds,consumedCount,previousProofDigest,historicalIds}=topology,index=historicalIds.indexOf(selected),edges=[evidence.ref(historicalIds[index-1]),evidence.ref(selected)];
    const nextTasks={...tasks},id=historyId(actor.uid,actor.requestId);
    for(const [rowId,field,value] of [[removed.parentId,'nextRecurringTaskId',removed.nextId],[removed.nextId,'recurringParentId',removed.parentId]]){
      const row=tasks[rowId];if(!revision(row.revision+1)||row.history.some(e=>e.id===id))return null;
      nextTasks[rowId]={...row,[field]:value,revision:row.revision+1,updatedBy:actor.displayName,updatedAt:actor.now,history:[...row.history,{id,author:actor.displayName,text:audit,createdAt:actor.now}]};
    }
    delete nextTasks[selected];
    const body={version:1,roomId:actor.roomId,uid:actor.uid,requestId:actor.requestId,committedAt:actor.now,root,removed,consumedCount,edges,survivors:survivorIds.map(id=>survivorProof(nextTasks[id])),previousProofDigest,removedBefore:{...survivorProof(old),createdAt:old.createdAt}};
    const priorReceiptDigest=receiptCutoff([...state.history,{proof:body}],state.history.length,evidence.receipts);if(!priorReceiptDigest)return null;
    body.priorReceiptDigest=priorReceiptDigest;
    const proof={...body,proofDigest:hash(['recurring-middle-removal-v1',body])},nextOps=appendRecurringMiddleHistoryProofV1(ops,proof);if(!nextOps)return null;
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...nextOps,taskLifecycleTombstones:{...ops.taskLifecycleTombstones,[selected]:removed.revision}}};
    return reviewRecurringMiddleHistoryStateV1(candidate,root,actor.roomId,{uid:actor.uid,requestId:actor.requestId})?{candidate,proof,series:state}:null;
  }catch{return null;}
}
