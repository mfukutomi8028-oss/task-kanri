// Internal, unpersisted candidate for stopping a previously reviewed linear
// series. The caller establishes current authority and verifies the source.
// A stop proof preserves history; it is not itself a write authorization.
import {createHash} from 'node:crypto';
import {appendRecurringRemovalProofV1,readRecurringRemovalProofV1,isRecurringRemovalProofPathV1} from './task-recurring-removal-ledgers-v1.mjs';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {planRecurringRemovalProofV1} from './task-recurring-removal-proof-v1.mjs';
import {survivorProof,reviewStatusHistory} from './task-recurring-survivor-history-v1.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const event=(row,uid,op,at)=>Array.isArray(row?.history)&&row.history.filter(e=>e?.id===historyId(uid,op)).length===1?row.history.find(e=>e.id===historyId(uid,op)&&e.createdAt===at&&typeof e.author==='string'&&e.author&&typeof e.text==='string'):null;
const message='Recurring series stopped; subsequent occurrences removed.';
const receiptKeys=['kind','taskKey','revision','digest','authorUid','committedAt','successorId','successorDate'];
const ledgers=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits']);
function suffixEdges(writes,removed,stopAfterId,at){
  if(!record(writes))return null;
  const targets=new Set(removed.map(s=>s.id)),parents=new Map(removed.map(s=>[s.parentId,s])),found=new Map();
  for(const [uid,entries] of Object.entries(writes)){
    if(!safeKey(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!safeKey(op)||!record(r))return null;
      if(r.kind==='recurring-rule-update'&&targets.has(r.selectedId))return null;
      if(r.kind!=='recurring-status'||!r.successorId||!targets.has(r.taskKey)&&!targets.has(r.successorId)&&r.taskKey!==stopAfterId)continue;
      const target=parents.get(r.taskKey);
      if(!target||found.has(r.taskKey)||!exact(r,receiptKeys)||r.authorUid!==uid||!revision(r.revision)||!digest(r.digest)||!stamp(r.committedAt)||r.committedAt>at||r.successorId!==target.id||r.successorDate!==target.occurrenceDate)return null;
      found.set(r.taskKey,{from:r.taskKey,to:r.successorId,uid,op,receiptDigest:hash(r)});
    }
  }
  if(found.size!==removed.length)return null;
  return removed.map(s=>found.get(s.parentId));
}
const hasRemovedReference=(room,removed,uid,requestId)=>{
  const ids=new Set(removed.map(s=>s.id)),long=[...ids].filter(id=>id.length>=32);
  const scan=scanStagedRoom(room,(value,path)=>!(path[0]==='operations'&&ledgers.has(path[1]))&&!isRecurringRemovalProofPathV1(path,'recurringStoppedSuffixV1',uid,requestId)&&typeof value==='string'&&(ids.has(value)||long.some(id=>value.includes(id))));
  return scan.status!=='ok'||scan.found;
};
export function buildRecurringStoppedSuffixV1(room,series,selected,actor){
  try{
    if(scanStagedRoom(room).status!=='ok'||!record(actor)||!safeKey(actor.uid)||!safeKey(actor.roomId)||!safeKey(actor.requestId)||!['editor','admin'].includes(actor.role)||!stamp(actor.now)||typeof actor.displayName!=='string'||!actor.displayName||actor.displayName.length>64)return null;
    const topology=planRecurringRemovalProofV1(room,series,selected,'following');
    if(!topology||!topology.stopAfterId||topology.requiresRootProof)return null;
    const {root,removed,survivorIds,consumedCount,stopAfterId}=topology,tasks=room.shared.tasks,ops=room.operations,writes=ops.taskLifecycleWrites;
    if(!record(writes)||own(writes[actor.uid]??{},actor.requestId))return null;
    const starts=room.shared.taskStarts??{},tombstones=ops.taskLifecycleTombstones??{};
    if(!record(starts)||!record(tombstones)||removed.some(s=>own(starts,s.id)||tasks[s.id].knowledgeId))return null;
    const edges=suffixEdges(writes,removed,stopAfterId,actor.now);if(!edges)return null;
    let prior=0;
    for(const e of edges){
      const r=writes[e.uid][e.op],from=tasks[e.from],to=tasks[e.to],created=event(to,e.uid,e.op,r.committedAt);
      if(r.revision>from.revision||r.committedAt<prior||to.createdAt!==r.committedAt||to.operationId!==to.id||!event(from,e.uid,e.op,r.committedAt)||!created||created.author!==to.createdBy)return null;
      prior=r.committedAt;
    }
    const tail=tasks[stopAfterId],auditId=historyId(actor.uid,actor.requestId);
    if(!Array.isArray(tail.history)||tail.history.some(e=>e?.id===auditId)||!revision(tail.revision+1))return null;
    const nextTasks={...tasks,[stopAfterId]:{...tail,nextRecurringTaskId:'',revision:tail.revision+1,updatedBy:actor.displayName,updatedAt:Math.max(actor.now,tail.updatedAt??0),history:[...tail.history,{id:auditId,author:actor.displayName,text:message,createdAt:actor.now}]}};
    const nextTombstones={...tombstones};for(const s of removed){delete nextTasks[s.id];nextTombstones[s.id]=s.revision;}
    const body={version:1,roomId:actor.roomId,uid:actor.uid,requestId:actor.requestId,committedAt:actor.now,root,stopAfterId,consumedCount,removed,edges,survivors:survivorIds.map(id=>survivorProof(nextTasks[id]))};
    const proof={...body,proofDigest:hash(['recurring-stopped-suffix-v1',body])};
    const nextOps=appendRecurringRemovalProofV1(ops,'recurringStoppedSuffixV1',proof);if(!nextOps)return null;
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...nextOps,taskLifecycleTombstones:nextTombstones}};
    return reviewRecurringStoppedSuffixV1(candidate,actor.roomId,actor.uid,actor.requestId)?{candidate,proof}:null;
  }catch{return null;}
}
// Historical review supports status-only transitions and never generation.
// The ordinary writer remains closed until an authoritative stop receipt exists.
export function reviewRecurringStoppedSuffixV1(room,roomId,uid,requestId){return reviewStopped(room,roomId,uid,requestId,false);}
export function reviewRecurringStoppedSuffixHistoryV1(room,roomId,uid,requestId){return reviewStopped(room,roomId,uid,requestId,true);}
function reviewStopped(room,roomId,uid,requestId,historical){
  try{
    if(!safeKey(roomId)||!safeKey(uid)||!safeKey(requestId)||scanStagedRoom(room).status!=='ok')return false;
    const ops=room?.operations,tasks=room?.shared?.tasks,tombstones=ops?.taskLifecycleTombstones;
    if(!record(ops)||!record(tasks)||!record(tombstones))return false;
    const proof=readRecurringRemovalProofV1(ops,roomId,'recurringStoppedSuffixV1',uid,requestId);
    if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','stopAfterId','consumedCount','removed','edges','survivors','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!key(proof.root)||!digest(proof.proofDigest))return false;
    const {proofDigest,...body}=proof;if(hash(['recurring-stopped-suffix-v1',body])!==proofDigest)return false;
    const {root,stopAfterId,consumedCount,removed,survivors,edges,committedAt}=proof;
    if(!Array.isArray(removed)||!removed.length||!Array.isArray(survivors)||!survivors.length||removed.length+survivors.length>500||consumedCount!==removed.length+survivors.length-1||survivors[0]?.id!==root||survivors.at(-1)?.id!==stopAfterId)return false;
    const ids=[...survivors.map(s=>s?.id),...removed.map(s=>s?.id)];if(!ids.every(key)||new Set(ids).size!==ids.length)return false;
    let priorDate='';
    for(const [i,s] of survivors.entries()){
      const row=own(tasks,s.id)?tasks[s.id]:null,r=row?.recurrenceRule;
      if(!exact(s,['id','rowDigest','revision','historyLength','historyDigest','staticDigest','status','updatedAt'])||!digest(s.rowDigest)||!record(row)||row.id!==s.id||!revision(row.revision)||own(tombstones,s.id)||r?.seriesId!==root||row.recurringParentId!==(ids[i-1]??'')||row.nextRecurringTaskId!==(survivors[i+1]?.id??'')||r.generatedCount!==i+1||!(historical?reviewStatusHistory(row,s,ops.taskLifecycleWrites,roomId,committedAt):isDeepStrictEqual(s,survivorProof(row))))return false;
      if(i===0?r.occurrenceDate!=='':!day(r.occurrenceDate)||r.occurrenceDate<=priorDate||s.id!=='rec-'+root+'-'+r.occurrenceDate)return false;
      priorDate=r.occurrenceDate;
    }
    for(const [j,s] of removed.entries()){
      const i=survivors.length+j;
      if(!exact(s,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||!revision(s.revision-1)||s.parentId!==ids[i-1]||s.nextId!==(ids[i+1]??'')||!day(s.occurrenceDate)||s.occurrenceDate<=priorDate||s.id!=='rec-'+root+'-'+s.occurrenceDate||s.generatedCount!==i+Number(Boolean(s.nextId))||own(tasks,s.id)||!own(tombstones,s.id)||tombstones[s.id]!==s.revision)return false;
      priorDate=s.occurrenceDate;
    }
    const verified=suffixEdges(ops.taskLifecycleWrites,removed,stopAfterId,committedAt);
    if(!verified||!isDeepStrictEqual(edges,verified))return false;
    const tail=tasks[stopAfterId],first=verified[0],receipt=ops.taskLifecycleWrites[first.uid][first.op];
    if(receipt.revision>=survivors.at(-1).revision||!event(tail,first.uid,first.op,receipt.committedAt)||event(tail,uid,requestId,committedAt)?.text!==message||tail.history[survivors.at(-1).historyLength-1]?.id!==historyId(uid,requestId))return false;
    let prior=receipt.committedAt;
    for(let j=1;j<verified.length;j++){const e=verified[j],r=ops.taskLifecycleWrites[e.uid][e.op];if(r.revision>=removed[j-1].revision||r.committedAt<prior)return false;prior=r.committedAt;}
    const live=new Set(survivors.map(s=>s.id)),historicalIds=new Set(ids);
    for(const [id,row] of Object.entries(tasks))if(!live.has(id)&&record(row)&&(row.recurrenceRule?.seriesId===root||historicalIds.has(row.recurringParentId)||historicalIds.has(row.nextRecurringTaskId)))return false;
    return !hasRemovedReference(room,removed,uid,requestId);
  }catch{return false;}
}
