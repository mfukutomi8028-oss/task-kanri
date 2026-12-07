// Candidate-only removal of the original root with existing or new children.
// The caller must establish current authority and review the original series.
// Digests preserve consistency, not authorization. No persisted writes here.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {planRecurringRemovalProofV1} from './task-recurring-removal-proof-v1.mjs';
import {nextTaskRecurrenceV1,reviewedTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {buildRecurringTaskSuccessorV1} from './task-recurring-successor-v1.mjs';
import {survivorProof,reviewStatusHistory} from './task-recurring-survivor-history-v1.mjs';
import {archiveRecurringRuleUpdatesV1} from './task-recurring-rule-evidence-v1.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const event=(row,uid,op,at)=>Array.isArray(row?.history)&&row.history.filter(e=>e?.id===historyId(uid,op)).length===1?row.history.find(e=>e.id===historyId(uid,op)&&e.createdAt===at&&typeof e.author==='string'&&e.author&&typeof e.text==='string'):null;
const message='Original recurring task removed; existing series identity retained.';
const proofKey='recurringRootRemovalsV1';
const historicalLedgers=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits',proofKey]);
const competing=ops=>['recurringMiddleRemovalsV1','recurringStoppedSuffixV1','recurringTailSkipsV1'].some(k=>own(ops,k));
const receiptKeys=['kind','taskKey','revision','digest','authorUid','committedAt'];
const validReceipt=(r,uid,extra)=>exact(r,[...receiptKeys,...extra])&&r.authorUid===uid&&revision(r.revision)&&digest(r.digest)&&stamp(r.committedAt);
const ruleDigest=row=>{const {seriesId,occurrenceDate,generatedCount,...rule}=row.recurrenceRule;return hash([row.recurrence,rule]);};
// The original root identity is still embedded in descendant IDs. Exempt
// only the already reviewed live series' exact structural values and keys.
function noExternalRootReference(room,root,ids){
  const live=new Set(ids),tasks=room.shared.tasks;
  const scan=scanStagedRoom(room,(value,path)=>{
    if(typeof value!=='string'||!(value===root||value.includes(root)))return false;
    const [a,b,c,d,e]=path;
    if(a==='operations'&&historicalLedgers.has(b))return false;
    if(a==='shared'&&b==='tasks'&&live.has(c)){
      const row=tasks[c];
      if(path.length===3&&value===c)return false;
      if(path.length===4&&['id','operationId','recurringParentId','nextRecurringTaskId'].includes(d)&&value===row[d])return false;
      if(path.length===5&&d==='recurrenceRule'&&e==='seriesId'&&value===root)return false;
    }
    return true;
  });
  return scan.status==='ok'&&!scan.found;
}
// Bind the original creation, rule changes and every original generation
// edge to the proof. Later status generation uses separate verified edges.
function originalEvidence(room,root,ids,rootRevision,rootCreatedAt,at,{roomId,source=null,replacementId=null,continuations=new Map(),newIds=new Set(),baselineRevisions=null}={}){
  const tasks=room.shared.tasks,writes=room.operations.taskLifecycleWrites,positions=new Map([root,...ids].map((id,i)=>[id,i]));
  if(!record(writes))return null;
  let creation=null;const edges=new Map(),seenLater=new Set(),updates=[];
  for(const [uid,entries] of Object.entries(writes)){
    if(!safeKey(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!safeKey(op)||!record(r))return null;
      if(r.kind==='recurring-rule-update'){
        if(r.taskKey===root){updates.push({uid,op,r});continue;}
        if(positions.has(r.selectedId)||r.selectedId===replacementId||newIds.has(r.selectedId))return null;
      }
      if(r.kind==='create-recurring'&&r.taskKey===root){
        if(creation||!validReceipt(r,uid,['recurrenceDigest'])||!digest(r.recurrenceDigest)||r.revision!==1||root!=='formalTask_'+hash([uid,op])||r.committedAt!==rootCreatedAt||r.committedAt>at)return null;
        if(source&&event(source,uid,op,r.committedAt)?.text!=='\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002')return null;
        creation={uid,op,receiptDigest:hash(r)};
      }
      if(r.kind!=='recurring-status')continue;
      if(replacementId&&r.successorId===replacementId)return null;
      if(newIds.has(r.taskKey)&&(r.revision<=1||r.committedAt<tasks[r.taskKey]?.createdAt))return null;
      if(!r.successorId)continue;
      const later=continuations.get(r.taskKey);
      if(later){
        if(seenLater.has(r.taskKey)||r.revision<=later.baseRevision||r.committedAt<at||r.successorId!==later.id||!validReceipt(r,uid,['successorId','successorDate'])||r.successorDate!==tasks[later.id]?.recurrenceRule?.occurrenceDate||r.committedAt!==tasks[later.id]?.createdAt)return null;
        seenLater.add(r.taskKey);continue;
      }
      if(newIds.has(r.taskKey)||newIds.has(r.successorId))return null;
      if(!positions.has(r.taskKey)&&!positions.has(r.successorId))continue;
      const i=positions.get(r.taskKey),to=tasks[r.successorId],from=i===0?source:tasks[r.taskKey];
      if(i===undefined||i>=ids.length||r.successorId!==ids[i]||edges.has(i)||!validReceipt(r,uid,['successorId','successorDate'])||!record(to)||r.revision>(i===0?rootRevision:from?.revision)||r.successorDate!==to.recurrenceRule?.occurrenceDate||r.committedAt>at||r.committedAt!==to.createdAt||to.operationId!==to.id||event(to,uid,op,r.committedAt)?.author!==to.createdBy||from&&!event(from,uid,op,r.committedAt))return null;
      edges.set(i,{from:r.taskKey,to:r.successorId,uid,op,receiptDigest:hash(r)});
    }
  }
  if(!creation||edges.size!==ids.length||seenLater.size!==continuations.size)return null;
  const ordered=ids.map((_,i)=>edges.get(i));let prior=rootCreatedAt;
  for(const e of ordered){const r=writes[e.uid][e.op];if(r.committedAt<prior)return null;prior=r.committedAt;}
  let ruleUpdates=[];
  if(updates.length){
    const row=source??tasks[ids[0]??replacementId],rule=reviewedTaskRecurrenceV1(row);
    if(!rule)return null;
    const survivors=Object.fromEntries(ids.map(id=>[id,{row:tasks[id],revision:baselineRevisions?baselineRevisions[id]:tasks[id].revision}]));
    ruleUpdates=archiveRecurringRuleUpdatesV1({roomId,root,rootRevision,rootCreatedAt,committedAt:at,initialDigest:writes[creation.uid][creation.op].recurrenceDigest,currentRepeat:{method:rule.method,rule:rule.rule},updates,source,survivors});
    if(!ruleUpdates)return null;
  }
  return {creation,edges:ordered,ruleUpdates};
}
export function buildRecurringRootRemovalV1(room,series,selected,actor){
  try{
    if(scanStagedRoom(room).status!=='ok'||!record(actor)||!safeKey(actor.uid)||!safeKey(actor.roomId)||!safeKey(actor.requestId)||!['editor','admin'].includes(actor.role)||!stamp(actor.now)||typeof actor.displayName!=='string'||!actor.displayName||actor.displayName.length>64||!Array.isArray(series?.ids)||!series.ids.length||series.root!==selected)return null;
    const next=series.ids.length===1?nextTaskRecurrenceV1(room.shared?.tasks?.[selected],actor.now):null;
    const topology=planRecurringRemovalProofV1(room,series,selected,'one',next);
    // Exhaustion remains the existing full-series deletion path.
    if(!topology||!['keep-existing','replace-tail'].includes(topology.mode)||!topology.requiresRootProof)return null;
    const {root,survivorIds,consumedCount}=topology,removed=topology.removed[0],tasks=room.shared.tasks,ops=room.operations,source=tasks[root],first=tasks[survivorIds[0]];
    if(competing(ops)||own(ops,proofKey)||!record(ops.taskLifecycleWrites)||own(ops.taskLifecycleWrites[actor.uid]??{},actor.requestId)||!stamp(source.createdAt)||source.createdAt>actor.now||source.knowledgeId||own(room.shared.taskStarts??{},root))return null;
    const config=ruleDigest(source);if(!survivorIds.every(id=>ruleDigest(tasks[id])===config))return null;
    const evidence=originalEvidence(room,root,survivorIds,source.revision,source.createdAt,actor.now,{roomId:actor.roomId,source});if(!evidence)return null;
    const nextTasks={...tasks};let replacement=null;
    if(topology.replacement){
      const generated=buildRecurringTaskSuccessorV1(source,{uid:actor.uid,requestId:actor.requestId,author:actor.displayName,now:actor.now}),child=generated?.child;
      if(!child||child.id!==topology.replacement.id||child.recurrenceRule.generatedCount!==1||child.recurrenceRule.occurrenceDate!==topology.replacement.date||child.dueDate!==topology.replacement.dueDate||child.dueTime!==topology.replacement.dueTime)return null;
      // The original series identity survives, but the deleted root is not a live parent.
      nextTasks[child.id]={...child,recurringParentId:''};
      replacement={...topology.replacement,snapshot:survivorProof(nextTasks[child.id])};
    }else{
      const auditId=historyId(actor.uid,actor.requestId);
      if(!Array.isArray(first.history)||first.history.some(e=>e?.id===auditId)||!revision(first.revision+1))return null;
      nextTasks[first.id]={...first,recurringParentId:'',revision:first.revision+1,updatedBy:actor.displayName,updatedAt:Math.max(actor.now,first.updatedAt??0),history:[...first.history,{id:auditId,author:actor.displayName,text:message,createdAt:actor.now}]};
    }
    delete nextTasks[root];
    const body={version:1,roomId:actor.roomId,uid:actor.uid,requestId:actor.requestId,committedAt:actor.now,root,removed,rootCreatedAt:source.createdAt,ruleDigest:config,consumedCount,...evidence,survivors:survivorIds.map(id=>survivorProof(nextTasks[id])),replacement};
    const proof={...body,proofDigest:hash(['recurring-root-removal-v1',body])};
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...ops,taskLifecycleTombstones:{...(ops.taskLifecycleTombstones??{}),[root]:removed.revision},[proofKey]:{[actor.uid]:{[actor.requestId]:proof}}}};
    return reviewRecurringRootRemovalV1(candidate,actor.roomId,actor.uid,actor.requestId)?{candidate,proof}:null;
  }catch{return null;}
}
// Both views preserve the original root identity without storing its row.
// Only the historical view accepts later receipt-backed status transitions.
const snapshotKeys=['id','rowDigest','revision','historyLength','historyDigest','staticDigest','status','updatedAt'];
export function reviewRecurringRootRemovalV1(room,roomId,uid,requestId){return Boolean(reviewRoot(room,roomId,uid,requestId,false));}
export function reviewRecurringRootRemovalHistoryV1(room,roomId,uid,requestId){return reviewRoot(room,roomId,uid,requestId,true)||null;}
function reviewRoot(room,roomId,uid,requestId,historical){
  try{
    if(!safeKey(roomId)||!safeKey(uid)||!safeKey(requestId)||scanStagedRoom(room).status!=='ok')return false;
    const ops=room.operations,tasks=room.shared?.tasks,ledger=ops?.[proofKey],tombstones=ops?.taskLifecycleTombstones;
    if(!record(ops)||!record(tasks)||!record(tombstones)||competing(ops)||!exact(ledger,[uid])||!exact(ledger[uid],[requestId]))return false;
    const proof=ledger[uid][requestId];
    if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','removed','rootCreatedAt','ruleDigest','consumedCount','creation','edges','ruleUpdates','survivors','replacement','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!stamp(proof.rootCreatedAt)||proof.rootCreatedAt>proof.committedAt||!key(proof.root)||!digest(proof.ruleDigest)||!digest(proof.proofDigest))return false;
    const {proofDigest,...body}=proof;if(hash(['recurring-root-removal-v1',body])!==proofDigest)return false;
    const {root,removed,survivors,consumedCount,rootCreatedAt,committedAt,replacement}=proof;
    if(!exact(removed,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||removed.id!==root||removed.parentId!==''||removed.occurrenceDate!==''||removed.generatedCount!==(replacement===null?1:0)||!revision(removed.revision-1)||own(tasks,root)||!own(tombstones,root)||tombstones[root]!==removed.revision||own(room.shared.taskStarts??{},root)||!Array.isArray(survivors)||survivors.length>=500||consumedCount!==survivors.length)return false;
    const writes=ops.taskLifecycleWrites;if(!record(writes))return false;
    let snapshots=survivors;
    if(replacement!==null){
      if(survivors.length||removed.nextId!==''||!exact(replacement,['id','date','dueDate','dueTime','generatedCount','snapshot'])||!exact(replacement.snapshot,snapshotKeys)||replacement.snapshot.id!==replacement.id||replacement.snapshot.revision!==1||replacement.snapshot.historyLength!==1||!key(replacement.id)||!day(replacement.date)||replacement.id!=='rec-'+root+'-'+replacement.date||replacement.generatedCount!==1)return false;
      const child=own(tasks,replacement.id)?tasks[replacement.id]:null,created=event(child,uid,requestId,committedAt);
      if(!record(child)||child.createdAt!==committedAt||!created||created.author!==child.createdBy||child.dueDate!==replacement.dueDate||child.dueTime!==replacement.dueTime||child.recurrenceRule?.occurrenceDate!==replacement.date)return false;
      snapshots=[replacement.snapshot];
    }else if(!survivors.length||survivors[0]?.id!==removed.nextId)return false;
    const ids=snapshots.map(s=>s?.id);if(!ids.every(key)||new Set(ids).size!==ids.length||ids.includes(root))return false;
    let prior='',following=null;
    const continuations=new Map(),newIds=new Set(replacement?[replacement.id]:[]);
    for(const [i,s] of snapshots.entries()){
      const row=own(tasks,s.id)?tasks[s.id]:null,r=row?.recurrenceRule;
      const tail=i===snapshots.length-1;
      if(!exact(s,snapshotKeys)||!record(row)||row.id!==s.id||row.operationId!==s.id||!revision(row.revision)||own(tombstones,s.id)||!record(r)||r.seriesId!==root||!day(r.occurrenceDate)||r.occurrenceDate<=prior||s.id!=='rec-'+root+'-'+r.occurrenceDate||row.recurringParentId!==(ids[i-1]??'')||ruleDigest(row)!==proof.ruleDigest)return false;
      if(!historical||!tail){if(row.nextRecurringTaskId!==(ids[i+1]??'')||r.generatedCount!==i+1+Number(!tail))return false;}
      if(historical){
        if(!reviewedTaskRecurrenceV1(row))return false;
        const reviewed=reviewStatusHistory(row,s,writes,roomId,committedAt,tail?i+1:null,buildRecurringTaskSuccessorV1);if(!reviewed)return false;
        if(tail){following=reviewed.child;if(following)continuations.set(row.id,{id:following.id,baseRevision:s.revision});}
      }else if(!isDeepStrictEqual(s,survivorProof(row)))return false;
      prior=r.occurrenceDate;
    }
    if(replacement===null){
      const first=tasks[ids[0]],audit=event(first,uid,requestId,committedAt);
      if(!audit||audit.text!==message||first.history[snapshots[0].historyLength-1]?.id!==historyId(uid,requestId))return false;
    }
    while(following){
      if(ids.length>=499||ids.includes(following.id)||following.id===root||!own(tasks,following.id)||own(tombstones,following.id))return false;
      const row=tasks[following.id];if(!record(row)||row.id!==following.id||row.recurringParentId!==ids.at(-1)||!reviewedTaskRecurrenceV1(row)||ruleDigest(row)!==proof.ruleDigest)return false;
      const initial=survivorProof(following),reviewed=reviewStatusHistory(row,initial,writes,roomId,following.createdAt,following.recurrenceRule.generatedCount,buildRecurringTaskSuccessorV1);if(!reviewed)return false;
      ids.push(row.id);newIds.add(row.id);following=reviewed.child;
      if(following)continuations.set(row.id,{id:following.id,baseRevision:initial.revision});
    }
    // The first survivor's baseline includes the removal audit revision;
    // rule updates must have occurred before that revision was added.
    const baselineRevisions=Object.fromEntries(survivors.map((s,i)=>[s.id,s.revision-Number(i===0)]));
    const evidence=originalEvidence(room,root,survivors.map(s=>s.id),removed.revision-1,rootCreatedAt,committedAt,{roomId,replacementId:replacement?.id??null,continuations,newIds,baselineRevisions});
    if(!evidence||!isDeepStrictEqual(evidence.creation,proof.creation)||!isDeepStrictEqual(evidence.edges,proof.edges)||!isDeepStrictEqual(evidence.ruleUpdates,proof.ruleUpdates)||!noExternalRootReference(room,root,ids))return false;
    return {root,ids,consumedCount:tasks[ids.at(-1)].recurrenceRule.generatedCount,headId:ids[0],removedId:root};
  }catch{return false;}
}

// Exact receipt and replay for an already reviewed root-removal candidate.
// The scope planner is responsible for current authority and rule proof.
function expectedRootReceipt(room,intent,scope,historical){
  if(!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId)||!exact(intent,['kind','taskKey','expectedRevision','requestId','scope','confirmation'])||intent.kind!=='recurring-root-delete'||intent.scope!=='one'||!key(intent.taskKey)||!revision(intent.expectedRevision)||!revision(intent.expectedRevision+1)||!safeKey(intent.requestId)||!digest(intent.confirmation))return null;
  const {uid,roomId}=scope,{requestId,taskKey,expectedRevision}=intent;
  const series=reviewRoot(room,roomId,uid,requestId,historical);if(!series||series.root!==taskKey)return null;
  const ops=room.operations,proof=ops[proofKey][uid][requestId],writes=ops.taskLifecycleWrites[uid]??{};
  if(!record(writes)||proof.removed.revision!==expectedRevision+1)return null;
  const receipt={kind:intent.kind,taskKey,revision:expectedRevision+1,digest:hash(['recurring-root-delete-receipt-v1',roomId,uid,intent,proof.proofDigest]),authorUid:uid,committedAt:proof.committedAt,rootId:taskKey,proofDigest:proof.proofDigest,confirmation:intent.confirmation,successorId:proof.replacement?.id??'',successorDate:proof.replacement?.date??''};
  return {writes,receipt,series};
}
export function prepareRecurringRootRemovalReceiptV1(room,intent,scope){
  try{const expected=expectedRootReceipt(room,intent,scope,false);return expected&&!own(expected.writes,intent.requestId)?expected.receipt:null;}catch{return null;}
}
export function verifyRecurringRootRemovalReceiptV1(room,intent,scope){
  try{const expected=expectedRootReceipt(room,intent,scope,true);return expected&&own(expected.writes,intent.requestId)&&isDeepStrictEqual(expected.writes[intent.requestId],expected.receipt)?expected.receipt:null;}catch{return null;}
}
export function locateCommittedRecurringRootRemovalV1(room,roomId,root){
  try{
    if(!safeKey(roomId)||!key(root)||scanStagedRoom(room).status!=='ok')return null;
    const ops=room.operations,ledger=ops?.[proofKey];if(!record(ledger)||Reflect.ownKeys(ledger).length!==1)return null;
    const [uid]=Object.keys(ledger);if(!safeKey(uid)||!record(ledger[uid])||Reflect.ownKeys(ledger[uid]).length!==1)return null;
    const [requestId]=Object.keys(ledger[uid]);if(!safeKey(requestId))return null;
    const proof=ledger[uid][requestId],receipt=ops.taskLifecycleWrites?.[uid]?.[requestId];if(!record(proof)||proof.root!==root||!record(proof.removed)||!record(receipt))return null;
    const intent={kind:'recurring-root-delete',taskKey:root,expectedRevision:proof.removed.revision-1,requestId,scope:'one',confirmation:receipt.confirmation};
    const expected=expectedRootReceipt(room,intent,{uid,roomId},true);
    return expected&&isDeepStrictEqual(expected.receipt,receipt)?{uid,requestId,series:expected.series}:null;
  }catch{return null;}
}
