// Internal candidate for the first interior, single-occurrence removal only.
// Caller MUST verify the original series, authorization and dependencies first.
// This is not a persisted receipt format or a general post-removal series reviewer.
import {createHash} from 'node:crypto';
import {appendRecurringRemovalProofV1,readRecurringRemovalProofV1} from './task-recurring-removal-ledgers-v1.mjs';
import {isDeepStrictEqual} from 'node:util';
import {survivorProof,reviewStatusHistory} from './task-recurring-survivor-history-v1.mjs';
import {buildRecurringTaskSuccessorV1} from './task-recurring-successor-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-1;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const auditText='Recurring occurrence removed; existing successor retained.';
const history=(row,uid,op,at)=>Array.isArray(row?.history)&&row.history.filter(e=>e?.id===historyId(uid,op)).length===1&&row.history.some(e=>e?.id===historyId(uid,op)&&e.createdAt===at&&typeof e.author==='string'&&e.author&&typeof e.text==='string');
const validReceipt=(r,uid)=>exact(r,['kind','taskKey','revision','digest','authorUid','committedAt','successorId','successorDate'])&&r.kind==='recurring-status'&&r.authorUid===uid&&key(r.taskKey)&&key(r.successorId)&&revision(r.revision)&&digest(r.digest)&&stamp(r.committedAt)&&typeof r.successorDate==='string';
const receiptRef=(uid,op,r)=>({uid,op,receiptDigest:hash(r)});
function collectEdges(writes,ids,removed,tasks){
  const edges=[];
  for(const [uid,entries] of Object.entries(writes)){
    if(!key(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!key(op)||!record(r))return null;
      // Retaining a rule-update proof that depends on the deleted row needs
      // a separate archival contract. Do not silently discard that evidence.
      if(r.kind==='recurring-rule-update'&&r.selectedId===removed.id)return null;
      if(r.kind!=='recurring-status'||!r.successorId)continue;
      if(r.taskKey!==removed.id&&r.successorId!==removed.id)continue;
      if(!validReceipt(r,uid)||!ids.includes(r.taskKey)||!ids.includes(r.successorId))return null;
      const from=tasks[r.taskKey],to=tasks[r.successorId];
      if(from.nextRecurringTaskId!==to.id||to.recurringParentId!==from.id||r.successorDate!==to.recurrenceRule.occurrenceDate||r.revision>from.revision||r.committedAt!==to.createdAt||to.operationId!==to.id||!history(from,uid,op,r.committedAt)||!history(to,uid,op,r.committedAt))return null;
      edges.push({from:from.id,to:to.id,...receiptRef(uid,op,r)});
    }
  }
  const incoming=edges.filter(e=>e.from===removed.parentId&&e.to===removed.id),outgoing=edges.filter(e=>e.from===removed.id&&e.to===removed.nextId);
  return edges.length===2&&incoming.length===1&&outgoing.length===1?[incoming[0],outgoing[0]]:null;
}
export function buildRecurringMiddleRemovalV1(room,series,topology,actor){
  try{
    const tasks=room?.shared?.tasks,ops=room?.operations,writes=ops?.taskLifecycleWrites,ids=series?.ids,root=series?.root;
    if(!record(tasks)||!record(ops)||!record(writes)||!Array.isArray(ids)||ids.length<3||ids.length>500||ids[0]!==root||!ids.every(key)||new Set(ids).size!==ids.length||!record(topology)||topology.root!==root||topology.mode!=='keep-existing'||topology.replacement!==null||topology.requiresRootProof!==false||!Array.isArray(topology.removed)||topology.removed.length!==1)return null;
    if(!record(actor)||!key(actor.uid)||!key(actor.roomId)||!key(actor.requestId)||!['editor','admin'].includes(actor.role)||!stamp(actor.now)||typeof actor.displayName!=='string'||!actor.displayName||actor.displayName.length>64||own(writes[actor.uid]??{},actor.requestId))return null;
    const removed=topology.removed[0],index=ids.indexOf(removed?.id);
    if(index<=0||index>=ids.length-1||!exact(removed,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||removed.parentId!==ids[index-1]||removed.nextId!==ids[index+1]||topology.consumedCount!==ids.length-1||!isDeepStrictEqual(topology.survivorIds,ids.filter(id=>id!==removed.id)))return null;
    const tombstones=own(ops,'taskLifecycleTombstones')?ops.taskLifecycleTombstones:{};
    const starts=room.shared.taskStarts??{};
    if(!record(tombstones)||!record(starts)||own(starts,removed.id))return null;
    for(const [i,id] of ids.entries()){
      const row=own(tasks,id)?tasks[id]:null,r=row?.recurrenceRule;
      if(!record(row)||row.id!==id||!revision(row.revision)||own(tombstones,id)||!record(r)||r.seriesId!==root||row.recurringParentId!==(ids[i-1]??'')||row.nextRecurringTaskId!==(ids[i+1]??'')||r.generatedCount!==i+(i<ids.length-1?1:0)||!Array.isArray(row.history))return null;
    }
    const old=tasks[removed.id];
    if(old.knowledgeId||removed.revision!==old.revision+1||removed.occurrenceDate!==old.recurrenceRule.occurrenceDate||removed.generatedCount!==old.recurrenceRule.generatedCount)return null;
    const edges=collectEdges(writes,ids,removed,tasks);if(!edges)return null;
    const auditId=historyId(actor.uid,actor.requestId),nextTasks={...tasks};
    for(const [id,field,value] of [[removed.parentId,'nextRecurringTaskId',removed.nextId],[removed.nextId,'recurringParentId',removed.parentId]]){
      const row=tasks[id];if(row.history.some(e=>e?.id===auditId))return null;
      nextTasks[id]={...row,[field]:value,revision:row.revision+1,updatedBy:actor.displayName,updatedAt:Math.max(actor.now,Number.isSafeInteger(row.updatedAt)?row.updatedAt:0),history:[...row.history,{id:auditId,author:actor.displayName,text:auditText,createdAt:actor.now}]};
    }
    delete nextTasks[removed.id];
    // Keep only structural evidence and digests, not deleted task text.
    const body={version:1,roomId:actor.roomId,uid:actor.uid,requestId:actor.requestId,committedAt:actor.now,root,removed:{...removed},consumedCount:topology.consumedCount,edges,survivors:topology.survivorIds.map(id=>survivorProof(nextTasks[id]))};
    const proof={...body,proofDigest:hash(['recurring-middle-removal-v1',body])};
    const nextOps=appendRecurringRemovalProofV1(ops,'recurringMiddleRemovalsV1',proof);if(!nextOps)return null;
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...nextOps,taskLifecycleTombstones:{...tombstones,[removed.id]:removed.revision}}};
    return reviewRecurringMiddleRemovalV1(candidate,actor.roomId,actor.uid,actor.requestId)?{candidate,proof}:null;
  }catch{return null;}
}
// Immediate and historical views share the structural and tombstone checks.
// A digest is a consistency check, never an authentication tag.
export function reviewRecurringMiddleRemovalV1(room,roomId,uid,requestId){return reviewRemoval(room,roomId,uid,requestId,false);}
export function reviewRecurringMiddleRemovalHistoryV1(room,roomId,uid,requestId){return reviewRemoval(room,roomId,uid,requestId,true);}
function reviewRemoval(room,roomId,uid,requestId,allowStatusHistory){
  try{
    if(!key(roomId)||!key(uid)||!key(requestId))return false;
    const ops=room?.operations,tasks=room?.shared?.tasks,proof=readRecurringRemovalProofV1(ops,roomId,'recurringMiddleRemovalsV1',uid,requestId),writes=ops?.taskLifecycleWrites,tombstones=ops?.taskLifecycleTombstones;
    if(!record(tasks)||!record(writes)||!record(tombstones)||!exact(proof,['version','roomId','uid','requestId','committedAt','root','removed','consumedCount','edges','survivors','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!key(proof.root))return false;
    const {proofDigest,...body}=proof;if(!digest(proofDigest)||proofDigest!==hash(['recurring-middle-removal-v1',body]))return false;
    const {removed,edges,survivors,root,consumedCount}=proof;
    if(!exact(removed,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||![removed.id,removed.parentId,removed.nextId].every(key)||new Set([removed.id,removed.parentId,removed.nextId]).size!==3||removed.id===root||!revision(removed.revision-1)||own(tasks,removed.id)||own(room.shared.taskStarts??{},removed.id)||!own(tombstones,removed.id)||tombstones[removed.id]!==removed.revision||!Array.isArray(survivors)||survivors.length<2||survivors.length>499||survivors[0]?.id!==root||consumedCount!==survivors.length||!Array.isArray(edges)||edges.length!==2)return false;
    const ids=survivors.map(s=>s?.id);if(!ids.every(key)||new Set(ids).size!==ids.length)return false;
    const left=ids.indexOf(removed.parentId);if(left<0||ids[left+1]!==removed.nextId||removed.generatedCount!==left+2)return false;
    let child=null;
    for(const [i,s] of survivors.entries()){
      if(!exact(s,['id','rowDigest','revision','historyLength','historyDigest','staticDigest','status','updatedAt'])||!digest(s.rowDigest)||!own(tasks,s.id)||own(tombstones,s.id))return false;
      const row=tasks[s.id],r=row?.recurrenceRule;
      const tail=allowStatusHistory&&i===survivors.length-1;
      if(!record(row)||row.id!==s.id||row.recurringParentId!==(ids[i-1]??'')||(!tail&&row.nextRecurringTaskId!==(ids[i+1]??''))||r?.seriesId!==root)return false;
      if(allowStatusHistory){
        const reviewed=reviewStatusHistory(row,s,writes,roomId,proof.committedAt,tail?consumedCount:null,buildRecurringTaskSuccessorV1);if(!reviewed)return false;
        if(tail)child=reviewed.child;
      }else if(!isDeepStrictEqual(s,survivorProof(row)))return false;
      if((s.id===removed.parentId||s.id===removed.nextId)&&(!history(row,uid,requestId,proof.committedAt)||row.history[s.historyLength-1]?.text!==auditText||row.history[s.historyLength-1]?.id!==historyId(uid,requestId)))return false;
    }
    if(!allowStatusHistory&&tasks[ids.at(-1)].recurrenceRule.generatedCount!==consumedCount)return false;
    // Extend the live chain only by rederiving each child from its receipt.
    // The historical deleted slot still consumes its original quota.
    while(child){
      if(ids.length>=499||ids.includes(child.id)||child.id===removed.id||!own(tasks,child.id)||own(tombstones,child.id))return false;
      const row=tasks[child.id];if(!record(row)||row.id!==child.id||row.recurringParentId!==ids.at(-1))return false;
      const reviewed=reviewStatusHistory(row,survivorProof(child),writes,roomId,child.createdAt,child.recurrenceRule.generatedCount,buildRecurringTaskSuccessorV1);if(!reviewed)return false;
      ids.push(child.id);child=reviewed.child;
    }
    if(allowStatusHistory){
      const historical=[...ids.slice(0,left+1),removed.id,...ids.slice(left+1)];
      const positions=new Map(historical.map((id,i)=>[id,i])),seenEdges=new Set();
      for(const entries of Object.values(writes))for(const r of Object.values(entries)){
        if(r.kind!=='recurring-status'||!r.successorId||!positions.has(r.taskKey)&&!positions.has(r.successorId))continue;
        const index=positions.get(r.taskKey);if(index===undefined||historical[index+1]!==r.successorId||seenEdges.has(r.taskKey))return false;
        seenEdges.add(r.taskKey);
      }
      if(seenEdges.size!==historical.length-1)return false;
    }
    for(const [i,e] of edges.entries()){
      if(!exact(e,['from','to','uid','op','receiptDigest'])||!key(e.uid)||!key(e.op)||!digest(e.receiptDigest)||e.from!==(i===0?removed.parentId:removed.id)||e.to!==(i===0?removed.id:removed.nextId))return false;
      const r=writes[e.uid]?.[e.op];if(!validReceipt(r,e.uid)||hash(r)!==e.receiptDigest||r.taskKey!==e.from||r.successorId!==e.to)return false;
      const survivor=tasks[i===0?e.from:e.to];if(!history(survivor,e.uid,e.op,r.committedAt)||r.successorDate!==(i===0?removed.occurrenceDate:survivor.recurrenceRule.occurrenceDate))return false;
    }
    for(const [id,row] of Object.entries(tasks))if(!ids.includes(id)&&record(row)&&(row.recurrenceRule?.seriesId===root||[...ids,removed.id].includes(row.recurringParentId)||[...ids,removed.id].includes(row.nextRecurringTaskId)))return false;
    return true;
  }catch{return false;}
}
