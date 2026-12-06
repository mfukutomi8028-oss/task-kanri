// Candidate-only removal of the original root with existing or new children.
// The caller must establish current authority and review the original series.
// Digests preserve consistency, not authorization. No persisted writes here.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {planRecurringRemovalProofV1} from './task-recurring-removal-proof-v1.mjs';
import {nextTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {buildRecurringTaskSuccessorV1} from './task-recurring-successor-v1.mjs';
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
// One creation receipt and every original generation edge are bound to the
// proof. Root rule updates require a separate archival contract; fail closed.
function originalEvidence(room,root,ids,rootRevision,rootCreatedAt,at,source=null,replacementId=null){
  const tasks=room.shared.tasks,writes=room.operations.taskLifecycleWrites,positions=new Map([root,...ids].map((id,i)=>[id,i]));
  if(!record(writes))return null;
  let creation=null;const edges=new Map();
  for(const [uid,entries] of Object.entries(writes)){
    if(!safeKey(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!safeKey(op)||!record(r))return null;
      if(r.kind==='recurring-rule-update'&&(r.taskKey===root||positions.has(r.selectedId)||r.selectedId===replacementId))return null;
      if(r.kind==='create-recurring'&&r.taskKey===root){
        if(creation||!validReceipt(r,uid,['recurrenceDigest'])||!digest(r.recurrenceDigest)||r.revision!==1||root!=='formalTask_'+hash([uid,op])||r.committedAt!==rootCreatedAt||r.committedAt>at)return null;
        if(source&&event(source,uid,op,r.committedAt)?.text!=='\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002')return null;
        creation={uid,op,receiptDigest:hash(r)};
      }
      if(replacementId&&(r.taskKey===replacementId||r.successorId===replacementId))return null;
      if(r.kind!=='recurring-status'||!r.successorId||!positions.has(r.taskKey)&&!positions.has(r.successorId))continue;
      const i=positions.get(r.taskKey),to=tasks[r.successorId],from=i===0?source:tasks[r.taskKey];
      if(i===undefined||i>=ids.length||r.successorId!==ids[i]||edges.has(i)||!validReceipt(r,uid,['successorId','successorDate'])||!record(to)||r.revision>(i===0?rootRevision:from?.revision)||r.successorDate!==to.recurrenceRule?.occurrenceDate||r.committedAt>at||r.committedAt!==to.createdAt||to.operationId!==to.id||event(to,uid,op,r.committedAt)?.author!==to.createdBy||from&&!event(from,uid,op,r.committedAt))return null;
      edges.set(i,{from:r.taskKey,to:r.successorId,uid,op,receiptDigest:hash(r)});
    }
  }
  if(!creation||edges.size!==ids.length)return null;
  const ordered=ids.map((_,i)=>edges.get(i));let prior=rootCreatedAt;
  for(const e of ordered){const r=writes[e.uid][e.op];if(r.committedAt<prior)return null;prior=r.committedAt;}
  return {creation,edges:ordered};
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
    const evidence=originalEvidence(room,root,survivorIds,source.revision,source.createdAt,actor.now,source);if(!evidence)return null;
    const nextTasks={...tasks};let replacement=null;
    if(topology.replacement){
      const generated=buildRecurringTaskSuccessorV1(source,{uid:actor.uid,requestId:actor.requestId,author:actor.displayName,now:actor.now}),child=generated?.child;
      if(!child||child.id!==topology.replacement.id||child.recurrenceRule.generatedCount!==1||child.recurrenceRule.occurrenceDate!==topology.replacement.date||child.dueDate!==topology.replacement.dueDate||child.dueTime!==topology.replacement.dueTime)return null;
      // The original series identity survives, but the deleted root is not a live parent.
      nextTasks[child.id]={...child,recurringParentId:''};
      replacement={...topology.replacement,rowDigest:hash(nextTasks[child.id])};
    }else{
      const auditId=historyId(actor.uid,actor.requestId);
      if(!Array.isArray(first.history)||first.history.some(e=>e?.id===auditId)||!revision(first.revision+1))return null;
      nextTasks[first.id]={...first,recurringParentId:'',revision:first.revision+1,updatedBy:actor.displayName,updatedAt:Math.max(actor.now,first.updatedAt??0),history:[...first.history,{id:auditId,author:actor.displayName,text:message,createdAt:actor.now}]};
    }
    delete nextTasks[root];
    const body={version:1,roomId:actor.roomId,uid:actor.uid,requestId:actor.requestId,committedAt:actor.now,root,removed,rootCreatedAt:source.createdAt,ruleDigest:config,consumedCount,...evidence,survivors:survivorIds.map(id=>({id,rowDigest:hash(nextTasks[id])})),replacement};
    const proof={...body,proofDigest:hash(['recurring-root-removal-v1',body])};
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...ops,taskLifecycleTombstones:{...(ops.taskLifecycleTombstones??{}),[root]:removed.revision},[proofKey]:{[actor.uid]:{[actor.requestId]:proof}}}};
    return reviewRecurringRootRemovalV1(candidate,actor.roomId,actor.uid,actor.requestId)?{candidate,proof}:null;
  }catch{return null;}
}
// Immediate-state candidate review. Later status transitions and a durable
// receipt must be reviewed before any live persistence can be enabled.
export function reviewRecurringRootRemovalV1(room,roomId,uid,requestId){
  try{
    if(!safeKey(roomId)||!safeKey(uid)||!safeKey(requestId)||scanStagedRoom(room).status!=='ok')return false;
    const ops=room.operations,tasks=room.shared?.tasks,ledger=ops?.[proofKey],tombstones=ops?.taskLifecycleTombstones;
    if(!record(ops)||!record(tasks)||!record(tombstones)||competing(ops)||!exact(ledger,[uid])||!exact(ledger[uid],[requestId]))return false;
    const proof=ledger[uid][requestId];
    if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','removed','rootCreatedAt','ruleDigest','consumedCount','creation','edges','survivors','replacement','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!stamp(proof.rootCreatedAt)||proof.rootCreatedAt>proof.committedAt||!key(proof.root)||!digest(proof.ruleDigest)||!digest(proof.proofDigest))return false;
    const {proofDigest,...body}=proof;if(hash(['recurring-root-removal-v1',body])!==proofDigest)return false;
    const {root,removed,survivors,consumedCount,rootCreatedAt,committedAt,replacement}=proof;
    if(!exact(removed,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||removed.id!==root||removed.parentId!==''||removed.occurrenceDate!==''||removed.generatedCount!==(replacement===null?1:0)||!revision(removed.revision-1)||own(tasks,root)||!own(tombstones,root)||tombstones[root]!==removed.revision||own(room.shared.taskStarts??{},root)||!Array.isArray(survivors)||survivors.length>=500||consumedCount!==survivors.length)return false;
    let snapshots=survivors;
    if(replacement!==null){
      if(survivors.length||removed.nextId!==''||!exact(replacement,['id','date','dueDate','dueTime','generatedCount','rowDigest'])||!key(replacement.id)||!day(replacement.date)||replacement.id!=='rec-'+root+'-'+replacement.date||replacement.generatedCount!==1)return false;
      const child=own(tasks,replacement.id)?tasks[replacement.id]:null,created=event(child,uid,requestId,committedAt);
      if(!record(child)||child.revision!==1||child.createdAt!==committedAt||child.history.length!==1||!created||created.author!==child.createdBy||child.dueDate!==replacement.dueDate||child.dueTime!==replacement.dueTime||child.recurrenceRule?.occurrenceDate!==replacement.date)return false;
      snapshots=[{id:replacement.id,rowDigest:replacement.rowDigest}];
    }else if(!survivors.length||survivors[0]?.id!==removed.nextId)return false;
    const ids=snapshots.map(s=>s?.id);if(!ids.every(key)||new Set(ids).size!==ids.length||ids.includes(root))return false;
    let prior='';
    for(const [i,s] of snapshots.entries()){
      const row=own(tasks,s.id)?tasks[s.id]:null,r=row?.recurrenceRule;
      if(!exact(s,['id','rowDigest'])||!digest(s.rowDigest)||!record(row)||row.id!==s.id||row.operationId!==s.id||!revision(row.revision)||own(tombstones,s.id)||!record(r)||r.seriesId!==root||!day(r.occurrenceDate)||r.occurrenceDate<=prior||s.id!=='rec-'+root+'-'+r.occurrenceDate||row.recurringParentId!==(ids[i-1]??'')||row.nextRecurringTaskId!==(ids[i+1]??'')||r.generatedCount!==i+1+Number(i<ids.length-1)||ruleDigest(row)!==proof.ruleDigest||hash(row)!==s.rowDigest)return false;
      prior=r.occurrenceDate;
    }
    if(replacement===null){
      const first=tasks[ids[0]],audit=event(first,uid,requestId,committedAt);
      if(!audit||audit.text!==message||first.history.at(-1)?.id!==historyId(uid,requestId))return false;
    }
    const evidence=originalEvidence(room,root,survivors.map(s=>s.id),removed.revision-1,rootCreatedAt,committedAt,null,replacement?.id??null);
    if(!evidence||!isDeepStrictEqual(evidence.creation,proof.creation)||!isDeepStrictEqual(evidence.edges,proof.edges))return false;
    return noExternalRootReference(room,root,ids);
  }catch{return false;}
}
